"""Standard curve: a linear calibration with its 95 % prediction band, and unknowns read off the line."""
import numpy as np
import matplotlib.pyplot as plt
from scipy import stats

std = np.array([0, 0.125, 0.25, 0.5, 0.75, 1.0])                         # mg/mL BSA
a595 = np.array([[0.002, 0.000, 0.004], [0.079, 0.083, 0.076], [0.161, 0.155, 0.166],
                 [0.318, 0.326, 0.311], [0.470, 0.482, 0.465], [0.618, 0.611, 0.629]])
unknowns = {"lysate 1:10": (0.284, 10), "eluate F3": (0.402, 1)}           # signal, dilution factor

x, y = np.repeat(std, a595.shape[1]), a595.ravel()
fit = stats.linregress(x, y)
n, resid = len(x), y - (fit.intercept + fit.slope * x)
s = np.sqrt(np.sum(resid ** 2) / (n - 2))
t = stats.t.ppf(0.975, n - 2)
xs = np.linspace(0, std.max() * 1.05, 200)
band = t * s * np.sqrt(1 + 1 / n + (xs - x.mean()) ** 2 / np.sum((x - x.mean()) ** 2))

fig, ax = plt.subplots(figsize=(4.4, 3.2))
ax.fill_between(xs, fit.intercept + fit.slope * xs - band, fit.intercept + fit.slope * xs + band, color="#56B4E9", alpha=0.2, lw=0, label="95 % prediction band")
ax.plot(xs, fit.intercept + fit.slope * xs, color="#0072B2", lw=1.4, label=f"y = {fit.slope:.3f}x + {fit.intercept:.4f}, R$^2$ = {fit.rvalue**2:.4f}")
ax.errorbar(std, a595.mean(1), yerr=a595.std(1, ddof=1), fmt="o", ms=4, capsize=3, color="#0072B2")
for name, (sig, dil) in unknowns.items():
    c = (sig - fit.intercept) / fit.slope
    ax.plot(c, sig, "s", color="#D55E00", ms=5)
    ax.annotate(f"{name}: {c * dil:.2f} mg/mL", (c, sig), textcoords="offset points", xytext=(6, -12), fontsize=7)
    print(f"{name}: {c:.3f} mg/mL in the cuvette, {c * dil:.3f} mg/mL in the sample")
ax.set_xlabel("Protein (mg mL$^{-1}$)")
ax.set_ylabel("A$_{595}$")
ax.legend(frameon=False, fontsize=7, loc="upper left")
fig.tight_layout()
fig.savefig("std_curve.png", dpi=600, bbox_inches="tight")
plt.show()
