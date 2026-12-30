"""Dose-response curve: a four-parameter logistic on a log axis, with the IC50 and its 95 % confidence interval."""
import numpy as np
import matplotlib.pyplot as plt
from scipy import stats
from scipy.optimize import curve_fit

conc = np.array([0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100])                  # µM inhibitor
act = np.array([[99.2, 101.5, 98.1], [97.3, 95.2, 98.8], [90.1, 88.4, 92.0], [73.6, 75.9, 71.2], [47.5, 50.3, 45.8],
                [23.4, 21.7, 25.0], [9.6, 8.1, 10.9], [4.2, 3.5, 5.1], [2.1, 1.6, 2.9]])  # % activity


def four_pl(x, bottom, top, log_ic50, hill):
    return bottom + (top - bottom) / (1 + 10 ** ((np.log10(x) - log_ic50) * hill))


x, y = np.repeat(conc, act.shape[1]), act.ravel()
p, cov = curve_fit(four_pl, x, y, p0=[0, 100, 0, 1])
se = np.sqrt(np.diag(cov))
t = stats.t.ppf(0.975, len(x) - len(p))
ic50, lo, hi = 10 ** p[2], 10 ** (p[2] - t * se[2]), 10 ** (p[2] + t * se[2])

fig, ax = plt.subplots(figsize=(4.4, 3.2))
ax.errorbar(conc, act.mean(1), yerr=act.std(1, ddof=1), fmt="o", ms=4, capsize=3, color="#0072B2")
xs = np.logspace(np.log10(conc.min()) - 0.3, np.log10(conc.max()) + 0.3, 300)
ax.plot(xs, four_pl(xs, *p), color="#D55E00", lw=1.6)
ax.axvline(ic50, color="0.6", ls=":", lw=1)
ax.set_xscale("log")
ax.set_xlabel("[Inhibitor] (µM)")
ax.set_ylabel("Activity (% of control)")
ax.set_title(f"IC$_{{50}}$ = {ic50:.2f} µM (95 % CI {lo:.2f} to {hi:.2f}), Hill {p[3]:.2f}", fontsize=9)
fig.tight_layout()
fig.savefig("dose_response.png", dpi=600, bbox_inches="tight")
plt.show()
