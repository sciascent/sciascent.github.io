"""Growth curves: OD600 over time on a log axis, mean ± SD of replicate cultures, with the doubling time."""
import numpy as np
import matplotlib.pyplot as plt

t = np.arange(0, 12.5, 0.5)                                                # h
rng = np.random.default_rng(31)
def logistic(t, n0, r, k): return k / (1 + (k / n0 - 1) * np.exp(-r * t))
strains = {"wild type": (0.05, 0.85, 3.2), "ΔpetA": (0.05, 0.62, 2.6), "+ inducer": (0.05, 0.71, 2.1)}

fig, ax = plt.subplots(figsize=(4.6, 3.2))
for (name, (n0, r, k)), col in zip(strains.items(), ["#0072B2", "#D55E00", "#009E73"]):
    reps = np.array([logistic(t, n0, r * rng.normal(1, 0.03), k * rng.normal(1, 0.03)) * rng.normal(1, 0.02, t.size) for _ in range(3)])
    m, sd = reps.mean(0), reps.std(0, ddof=1)
    expo = (m > 0.1) & (m < 0.5 * k)                                         # exponential phase
    mu = np.polyfit(t[expo], np.log(m[expo]), 1)[0]
    ax.plot(t, m, color=col, lw=1.6, label=f"{name}, $t_d$ = {np.log(2) / mu * 60:.0f} min")
    ax.fill_between(t, m - sd, m + sd, color=col, alpha=0.2, lw=0)
ax.set_yscale("log")
ax.set_xlabel("Time (h)")
ax.set_ylabel("OD$_{600}$")
ax.legend(frameon=False, fontsize=8)
fig.tight_layout()
fig.savefig("growth.png", dpi=600, bbox_inches="tight")
plt.show()
