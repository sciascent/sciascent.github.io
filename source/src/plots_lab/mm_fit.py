"""Michaelis-Menten fit: initial rates against substrate, fitted by nonlinear least squares (not Lineweaver-Burk)."""
import numpy as np
import matplotlib.pyplot as plt
from scipy.optimize import curve_fit

S = np.array([0.025, 0.05, 0.1, 0.2, 0.4, 0.8, 1.6, 3.2])                 # mM, replace with your data
v = np.array([[9.8, 10.6, 9.1], [17.2, 18.4, 16.7], [29.1, 27.6, 30.3], [43.5, 45.2, 41.8],
              [58.6, 60.1, 57.0], [70.3, 71.9, 68.5], [77.4, 79.6, 76.1], [82.6, 84.0, 81.1]])  # µM/min, 3 replicates
E0 = 0.05                                                                    # µM enzyme in the assay


def mm(s, vmax, km):
    return vmax * s / (km + s)


x, y = np.repeat(S, v.shape[1]), v.ravel()                                  # fit every replicate
(vmax, km), cov = curve_fit(mm, x, y, p0=[y.max(), np.median(S)])
sv, sk = np.sqrt(np.diag(cov))
kcat = vmax / 60 / E0                                                        # µM/min / µM -> s^-1

fig, ax = plt.subplots(figsize=(4.4, 3.2))
ax.errorbar(S, v.mean(1), yerr=v.std(1, ddof=1), fmt="o", ms=4, capsize=3, color="#0072B2", label="mean ± SD")
xs = np.linspace(0, S.max() * 1.05, 300)
ax.plot(xs, mm(xs, vmax, km), color="#D55E00", lw=1.6,
        label=f"$K_m$ = {km:.3f} ± {sk:.3f} mM\n$k_{{cat}}$ = {kcat:.1f} s$^{{-1}}$")
ax.set_xlabel("[S] (mM)")
ax.set_ylabel("$v_0$ (µM min$^{-1}$)")
ax.set_xlim(0, None)
ax.set_ylim(0, None)
ax.legend(frameon=False, fontsize=8, loc="lower right")
fig.tight_layout()
fig.savefig("mm_fit.png", dpi=600, bbox_inches="tight")
plt.show()
