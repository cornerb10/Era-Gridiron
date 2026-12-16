#!/usr/bin/env python3
"""Build lockdown/data/nfl2025.json from nflverse 2025 data.

Inputs (download from github.com/nflverse/nflverse-data/releases):
  play_by_play_2025.csv.gz   (tag: pbp)
  pbp_participation_2025.csv (tag: pbp_participation)
  ftn_charting_2025.csv      (tag: ftn_charting)

Usage: python3 build_tendencies.py <dir with the three files> <output json>

What it produces
  teams[abbr].c[group][bucket]  concept counts (CONCEPTS order) for that team
  teams[abbr].g[bucket]         personnel-group counts (GROUPS order)
  teams[abbr].pool              real snaps: [kind, down, dist, ytg, qtr, clock, lead, week, opp, form, concept]
  league.c[group][bucket]       league-wide concept counts
  vs[concept][cov]              league pass results by coverage: [n, success %, yards/play]
  box[concept][light|normal|loaded]  league run results by defenders in the box

How a real play becomes a Lockdown concept
  Personnel group: no RB or 4+ WR -> empty; 2+ TE, 2+ backs, or under center with
  2 or fewer WR -> heavy; everything else -> spread (11/10 personnel).
  Runs: shotgun on 2nd/3rd/4th & 7+ -> draw; middle/guard -> inside zone;
  end -> outside zone; tackle -> power (heavy) or outside zone.
  Passes: screen flag -> screen; play-action deep from heavy -> play-action;
  otherwise the targeted receiver's route (GO -> four verticals, CORNER -> smash,
  SLANT -> slants, DRAG -> mesh, DIG -> dagger/stick by depth, and so on).
  Formation alignment (trips, bunch) isn't in public data, so a spread-group play
  gets a formation that fits its concept, picked deterministically.
Scrambles, sacks and plays with no route are left out of the concept counts.
"""
import sys, json, re, hashlib
import pandas as pd

CONCEPTS = ['mesh', 'smash', 'verts', 'flood', 'slants', 'curlflat', 'stick', 'dagger', 'ycross', 'screen', 'pa', 'iz', 'oz', 'power', 'draw']
GROUPS = ['spread', 'heavy', 'empty']
# formations each concept can line up in (mirrors PLAYS[*].forms in engine.js)
FORMS = {
    'mesh': ['spread', 'bunch', 'empty'], 'smash': ['spread', 'bunch', 'heavy', 'empty'], 'verts': ['spread', 'trips', 'empty', 'heavy'],
    'flood': ['trips'], 'slants': ['spread', 'trips', 'empty'], 'curlflat': ['spread', 'bunch', 'empty', 'trips', 'heavy'],
    'stick': ['trips', 'spread', 'bunch', 'heavy', 'empty'], 'dagger': ['spread', 'trips', 'empty', 'heavy'], 'ycross': ['spread', 'heavy'],
    'screen': ['spread', 'trips', 'bunch', 'heavy'], 'pa': ['heavy'], 'iz': ['heavy', 'spread', 'trips'], 'oz': ['heavy', 'bunch'],
    'power': ['heavy'], 'draw': ['spread', 'empty', 'trips'],
}
GROUP_FORMS = {'spread': ['spread', 'trips', 'bunch'], 'heavy': ['heavy'], 'empty': ['empty']}
FORM_SHARE = {'spread': 0.5, 'trips': 0.35, 'bunch': 0.15, 'heavy': 1, 'empty': 1}
# a concept a group can't line up for becomes the closest one it can
FALLBACK = {
    'heavy': {'mesh': 'ycross', 'flood': 'dagger', 'slants': 'stick', 'draw': 'iz'},
    'empty': {'flood': 'verts', 'ycross': 'mesh', 'screen': 'mesh', 'pa': 'verts', 'iz': 'draw', 'oz': 'draw', 'power': 'draw'},
    'spread': {'pa': 'dagger', 'power': 'iz'},
}
ROUTE = {'GO': 'verts', 'POST': 'verts', 'CORNER': 'smash', 'HITCH/CURL': 'curlflat', 'QUICK OUT': 'stick', 'DEEP OUT': 'flood',
         'SHALLOW CROSS/DRAG': 'mesh', 'SLANT': 'slants', 'SWING': 'curlflat', 'WHEEL': 'flood', 'TEXAS/ANGLE': 'mesh',
         'FLAT': 'curlflat', 'CROSS': 'ycross', 'SCREEN': 'screen'}
COV = {'COVER_0': 'c0', 'COVER_1': 'c1', 'COVER_2': 'c2', '2_MAN': 'c2', 'COVER_3': 'c3', 'COVER_9': 'c3', 'COVER_4': 'c4', 'COVER_6': 'c4'}
KIND_QUOTA = 18


def h(*parts):
    return int(hashlib.md5('|'.join(map(str, parts)).encode()).hexdigest()[:8], 16)


def personnel(s):
    c = {k: 0 for k in ('RB', 'FB', 'TE', 'WR')}
    for n, p in re.findall(r'(\d+) (RB|FB|TE|WR)', str(s)):
        c[p] += int(n)
    return c


def group_of(row):
    p = personnel(row.offense_personnel)
    backs = p['RB'] + p['FB']
    if backs == 0 or p['WR'] >= 4:
        return 'empty'
    if p['TE'] >= 2 or backs >= 2 or (row.offense_formation == 'UNDER CENTER' and p['WR'] <= 2):
        return 'heavy'
    return 'spread'


def raw_concept(row, grp):
    if row.play_type == 'run':
        if row.qb_scramble == 1:
            return None
        if row.shotgun == 1 and row.down >= 2 and row.ydstogo >= 7:
            return 'draw'
        if row.run_location == 'middle' or row.run_gap == 'guard':
            return 'iz'
        if row.run_gap == 'end':
            return 'oz'
        if row.run_gap == 'tackle':
            return 'power' if grp == 'heavy' else 'oz'
        return 'iz'
    if row.sack == 1:
        return None
    r, ay = row.route, row.air_yards
    if row.is_screen_pass is True or r == 'SCREEN':
        return 'screen'
    if row.is_play_action is True and grp == 'heavy' and ((ay == ay and ay >= 10) or r in ('POST', 'GO', 'IN/DIG', 'DEEP OUT')):
        return 'pa'
    if r == 'IN/DIG':
        return 'dagger' if (ay == ay and ay >= 8) else 'stick'
    if isinstance(r, str) and r in ROUTE:
        return ROUTE[r]
    if ay == ay:  # route missing but air yards known
        return 'verts' if ay >= 18 else 'dagger' if ay >= 9 else 'curlflat'
    return None


def to_group_concept(c, grp):
    c = FALLBACK[grp].get(c, c)
    assert any(f in GROUP_FORMS[grp] for f in FORMS[c]), (c, grp)
    return c


def pick_form(c, grp, key):
    opts = [f for f in GROUP_FORMS[grp] if f in FORMS[c]]
    tot = sum(FORM_SHARE[f] for f in opts)
    x = (h(key) % 10000) / 10000 * tot
    for f in opts:
        x -= FORM_SHARE[f]
        if x <= 0:
            return f
    return opts[-1]


def bucket(down, dist, ytg):
    d = 0 if dist <= 3 else 1 if dist <= 7 else 2
    return (int(down) - 1) * 6 + d * 2 + (1 if ytg <= 20 else 0)


def kind_of(row):
    if row.yardline_100 <= 20:
        return 'red'
    if row.down == 1 and row.ydstogo == 10:
        return 'first'
    if row.down == 2 and 4 <= row.ydstogo <= 10:
        return 'second'
    if row.down == 3 and row.ydstogo >= 8:
        return 'long'
    if row.down in (3, 4) and row.ydstogo <= 2:
        return 'short'
    return None


def main(src, out):
    pbp = pd.read_csv(f'{src}/play_by_play_2025.csv.gz', low_memory=False, usecols=[
        'game_id', 'play_id', 'season_type', 'week', 'posteam', 'defteam', 'down', 'ydstogo', 'yardline_100', 'qtr',
        'quarter_seconds_remaining', 'score_differential', 'play_type', 'air_yards', 'yards_gained', 'epa', 'success',
        'run_location', 'run_gap', 'shotgun', 'qb_scramble', 'sack', 'two_point_attempt'])
    part = pd.read_csv(f'{src}/pbp_participation_2025.csv', low_memory=False, usecols=[
        'nflverse_game_id', 'play_id', 'offense_formation', 'offense_personnel', 'route', 'defense_coverage_type', 'defenders_in_box'])
    ftn = pd.read_csv(f'{src}/ftn_charting_2025.csv', low_memory=False, usecols=[
        'nflverse_game_id', 'nflverse_play_id', 'is_play_action', 'is_screen_pass'])
    df = pbp.merge(part, left_on=['game_id', 'play_id'], right_on=['nflverse_game_id', 'play_id'], how='left')
    df = df.merge(ftn, left_on=['game_id', 'play_id'], right_on=['nflverse_game_id', 'nflverse_play_id'], how='left')
    df = df[df.play_type.isin(['pass', 'run']) & df.down.notna() & (df.two_point_attempt != 1) & df.offense_personnel.notna()]
    print('scrimmage plays with personnel:', len(df), file=sys.stderr)
    print('routes seen:', sorted(df.route.dropna().unique().tolist()), file=sys.stderr)

    teams, league = {}, {g: [[0] * len(CONCEPTS) for _ in range(24)] for g in GROUPS}
    vs = {c: {} for c in CONCEPTS}
    box = {c: {} for c in CONCEPTS}
    pools = {}
    skipped = 0
    for row in df.itertuples(index=False):
        grp = group_of(row)
        c = raw_concept(row, grp)
        t = teams.setdefault(row.posteam, {'c': {g: [[0] * len(CONCEPTS) for _ in range(24)] for g in GROUPS},
                                           'g': [[0] * len(GROUPS) for _ in range(24)], 'n': 0})
        b = bucket(row.down, row.ydstogo, row.yardline_100)
        t['g'][b][GROUPS.index(grp)] += 1
        if c is None:
            skipped += 1
            continue
        raw = c
        c = to_group_concept(c, grp)
        i = CONCEPTS.index(c)
        t['c'][grp][b][i] += 1
        t['n'] += 1
        league[grp][b][i] += 1
        if row.play_type == 'run' and row.defenders_in_box == row.defenders_in_box and row.epa == row.epa:
            bb = 'light' if row.defenders_in_box <= 6 else 'normal' if row.defenders_in_box == 7 else 'loaded'
            s = box[raw].setdefault(bb, [0, 0, 0.0])
            s[0] += 1; s[1] += 1 if row.epa > 0 else 0; s[2] += row.yards_gained if row.yards_gained == row.yards_gained else 0
        cov = COV.get(row.defense_coverage_type)
        if cov and row.epa == row.epa:
            s = vs[raw].setdefault(cov, [0, 0, 0.0])
            s[0] += 1; s[1] += 1 if row.epa > 0 else 0; s[2] += row.yards_gained if row.yards_gained == row.yards_gained else 0
        k = kind_of(row)
        if k and row.season_type == 'REG':
            form = pick_form(c, grp, f'{row.game_id}:{row.play_id}')
            clock = int(row.quarter_seconds_remaining) if row.quarter_seconds_remaining == row.quarter_seconds_remaining else 0
            ytg = int(row.yardline_100); dist = int(min(row.ydstogo, ytg))
            pools.setdefault(row.posteam, {}).setdefault(k, []).append(
                (h(row.game_id, row.play_id), [k, int(row.down), dist, ytg, int(row.qtr), clock,
                                               int(-row.score_differential) if row.score_differential == row.score_differential else 0,
                                               int(row.week), row.defteam, form, c]))
    print('skipped (scramble/sack/no route):', skipped, file=sys.stderr)

    out_teams = {}
    for abbr, t in sorted(teams.items()):
        pool = []
        for k, rows in pools.get(abbr, {}).items():
            rows.sort(key=lambda x: x[0])  # deterministic shuffle
            pool += [r for _, r in rows[:KIND_QUOTA]]
        # drop all-zero buckets to keep the file small
        out_teams[abbr] = {'n': t['n'],
                           'c': {g: {str(b): v for b, v in enumerate(t['c'][g]) if any(v)} for g in GROUPS},
                           'g': {str(b): v for b, v in enumerate(t['g']) if any(v)},
                           'pool': pool}
    out_vs = {c: {cov: [s[0], round(100 * s[1] / s[0]), round(s[2] / s[0], 1)] for cov, s in d.items() if s[0] >= 25}
              for c, d in vs.items()}
    out_box = {c: {k: [s[0], round(100 * s[1] / s[0]), round(s[2] / s[0], 1)] for k, s in d.items() if s[0] >= 25}
               for c, d in box.items() if d}
    data = {'season': 2025, 'source': 'nflverse play-by-play, participation and FTN charting',
            'concepts': CONCEPTS, 'groups': GROUPS, 'teams': out_teams,
            'league': {g: {str(b): v for b, v in enumerate(league[g]) if any(v)} for g in GROUPS}, 'vs': out_vs, 'box': out_box}
    with open(out, 'w') as f:
        json.dump(data, f, separators=(',', ':'))
    print('teams:', len(out_teams), 'pool sizes:', min(len(t['pool']) for t in out_teams.values()), '-',
          max(len(t['pool']) for t in out_teams.values()), file=sys.stderr)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
