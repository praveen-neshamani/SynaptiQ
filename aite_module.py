"""AITE reference/demo simulation ONLY — NOT production code or research evidence.

This file is a small, assumption-driven toy model that illustrates the general
ideas behind SynaptiQ's AITE loop (sticky hash A/B assignment, pooled
epsilon-greedy Beta bandit with exact propensities, and round-0 IPS auditing).

IMPORTANT:
- It is NOT imported by the production application and is NOT part of the
  SynaptiQ runtime or data pipeline.
- The arm names, true success probabilities, and simulated students below are
  hardcoded assumptions for illustration. They must never be cited as evidence
  that the production algorithm works or beats an alternative.
- Production implementation lives in `lib/aite/engine.ts`, `app/api/aite/*`,
  and `lib/db/schema.sql` (Supabase RPCs).

Run for local demonstration only: `python aite_module.py` (numpy only).
"""

import hashlib

import numpy as np

# Illustrative arms for the toy simulation only. The production catalog is
# defined in lib/aite/content-catalog.ts and aite_catalog_arms in Supabase.
ARMS = ["video", "simulation", "compiler", "flashcards", "tutorial_notes", "mini_app"]

# Synthetic world assumptions used only to drive this demo. These are not
# measured effects and are not shared with the production system.
TRUE = {
    "recursion": dict(video=0.35, simulation=0.7, compiler=0.5, flashcards=0.2, tutorial_notes=0.4, mini_app=0.5),
    "big_o": dict(video=0.35, simulation=0.3, compiler=0.4, flashcards=0.6, tutorial_notes=0.7, mini_app=0.3),
}


class ConceptPolicy:
    """One per concept. Beta mean + eps-greedy with random tie-breaking so propensities stay exact & auditable."""

    def __init__(self, rng, eps=0.2):
        self.rng = rng
        self.ab = {a: [1, 1] for a in ARMS}
        self.eps = eps

    def choose(self, exclude=()):
        arms = [a for a in ARMS if a not in exclude]
        mean = {a: self.ab[a][0] / sum(self.ab[a]) for a in arms}
        best_val = max(mean.values())
        top = [a for a in arms if mean[a] == best_val]
        best = top[self.rng.integers(len(top))]
        a = arms[self.rng.integers(len(arms))] if self.rng.random() < self.eps else best
        p = self.eps / len(arms) + (1 - self.eps) * (1 / len(top) if a in top else 0.0)
        return a, p, arms

    def update(self, arm, success):
        self.ab[arm][0 if success else 1] += 1


class MetaPolicy:
    """Sticky hash assignment: same (student, concept) always lands in the same arm of the experiment."""

    def __init__(self, rng):
        self.rng = rng
        self.concepts = {}

    def group(self, sid, concept):
        return "aite" if int(hashlib.md5(f"{sid}|{concept}".encode()).hexdigest(), 16) % 2 else "control"

    def policy(self, concept):
        return self.concepts.setdefault(concept, ConceptPolicy(self.rng))


def run_simulation(seed=1):
    rng = np.random.default_rng(seed)
    meta = MetaPolicy(rng)
    log = []
    res = {"aite": [], "control": []}

    for sid in range(4000):
        c = ["recursion", "big_o"][sid % 2]
        g = meta.group(sid, c)
        pol = meta.policy(c)
        failed = set()
        last = None
        for rnd in range(4):  # max 4 intervention rounds in this toy model
            if g == "control":
                arm, prop, eligible = "video", 1.0, ["video"]
            else:
                arm, prop, eligible = pol.choose(exclude=failed)
            # ASSUMPTION encoded for the demo: repeating a modality that just
            # failed is half as effective. Not a measured production effect.
            p = TRUE[c][arm] * (0.5 if arm == last else 1)
            ok = rng.random() < p
            log.append(
                dict(
                    sid=sid,
                    concept=c,
                    group=g,
                    round=rnd,
                    eligible=eligible,
                    arm=arm,
                    prop=prop,
                    reward=int(ok),
                )
            )
            if g == "aite":
                pol.update(arm, ok)
            if ok:
                break
            failed.add(arm)
            last = arm
        res[g].append(ok)

    return log, res


def ips_round0(log, concept, arm):
    """Unbiased off-policy value on round 0 (same candidate set) for the toy log."""
    rows = [r for r in log if r["group"] == "aite" and r["concept"] == concept and r["round"] == 0]
    if not rows:
        return 0.0
    return sum(r["reward"] / r["prop"] for r in rows if r["arm"] == arm) / len(rows)


def main():
    log, res = run_simulation()
    print(
        {
            g: f"{np.mean(v):.3f} mastered within 4 rounds (n={len(v)})"
            for g, v in res.items()
        }
    )
    for c in TRUE:
        print(c, "round-0 IPS:", {a: round(ips_round0(log, c, a), 2) for a in ARMS})


if __name__ == "__main__":
    main()
