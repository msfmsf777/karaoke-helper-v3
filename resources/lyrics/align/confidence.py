"""Labels for aligned lines: 'strong' (trust), 'approx' (probably close, worth a check) or 'blank' (no time).

The lab's round-7 rule: rule C from round 5, plus stretched lines blanked and a rap-safe wrong-song check.
Inputs per line: the aligner's start and features, and Whisper Base's start for the same line (None when Whisper
didn't confidently match it).
"""

RULE = dict(mean=0.15, llr=-0.28, llr_rescue=-0.9, w_rescue=1.0, spt=0.32, nb=0.06, wdis=1.5,
            blank_mean=0.05, blank_llr=-1.5, stretch=0.45, gate_window=1.0, gate_share=0.5, gate_min=2)


def lyrics_match(lines, p=RULE):
    """Whole-song check: do the lyrics belong to this audio? At least gate_min Whisper-matched lines must agree with
    the aligner within gate_window seconds, and they must be at least gate_share of all Whisper-matched lines."""
    anchors = [x for x in lines if x['start'] is not None and x['whisper_start'] is not None]
    agree = sum(abs(x['start'] - x['whisper_start']) <= p['gate_window'] for x in anchors)
    return agree >= p['gate_min'] and agree / len(anchors) >= p['gate_share'] if anchors else False, agree, len(anchors)


def classify(x, p=RULE):
    if x['mean_tok'] < p['blank_mean'] or x['llr_per_frame'] < p['blank_llr']:
        return 'blank'
    if x['sec_per_token'] > p['stretch']:
        return 'blank'
    wd = None if x['whisper_start'] is None else abs(x['start'] - x['whisper_start'])
    base = x['mean_tok'] >= p['mean'] and x['sec_per_token'] <= p['spt'] and x['nonblank_frac'] >= p['nb']
    if base and x['llr_per_frame'] >= p['llr']:
        return 'approx' if wd is not None and wd > p['wdis'] else 'strong'
    if base and wd is not None and wd <= p['w_rescue'] and x['llr_per_frame'] >= p['llr_rescue']:
        return 'strong'
    return 'approx'


def label_lines(lines, p=RULE):
    """lines: aligned rows with features (rows without a start are left alone). Returns (labels, check)
    where check = {'match': bool, 'agree': int, 'anchors': int}; every line is 'blank' when the check fails."""
    ok, agree, anchors = lyrics_match(lines, p)
    labels = [None if x['start'] is None else (classify(x, p) if ok else 'blank') for x in lines]
    return labels, {'match': ok, 'agree': agree, 'anchors': anchors}
