"""Bar chart with every replicate shown and a t-test: the honest way to plot a few measurements per group."""
import numpy as np
import matplotlib.pyplot as plt
from scipy import stats

groups = {"WT": [1.00, 0.94, 1.07, 1.02], "S131A": [0.03, 0.05, 0.02, 0.04], "W155F": [0.71, 0.78, 0.66, 0.74], "D177N": [0.12, 0.09, 0.15, 0.11]}  # relative activity
names, vals = list(groups), [np.array(v) for v in groups.values()]

fig, ax = plt.subplots(figsize=(4.0, 3.2))
ax.bar(names, [v.mean() for v in vals], yerr=[v.std(ddof=1) for v in vals], capsize=3, color="0.85", edgecolor="k", lw=0.6, width=0.6)
rng = np.random.default_rng(33)
for i, v in enumerate(vals):
    ax.scatter(i + rng.uniform(-0.12, 0.12, v.size), v, s=14, color="#0072B2", zorder=3)
top = max(v.max() for v in vals)
for i, v in enumerate(vals[1:], start=1):                                   # Welch's t-test against WT
    p = stats.ttest_ind(vals[0], v, equal_var=False).pvalue
    star = "***" if p < 0.001 else "**" if p < 0.01 else "*" if p < 0.05 else "n.s."
    ax.text(i, v.mean() + v.std(ddof=1) + 0.04 * top, star, ha="center", fontsize=8)
ax.set_ylabel("Activity (relative to WT)")
ax.set_ylim(0, top * 1.2)
fig.tight_layout()
fig.savefig("bar_points.png", dpi=600, bbox_inches="tight")
plt.show()
