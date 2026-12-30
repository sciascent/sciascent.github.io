"""Thermal melt (DSF / nanoDSF): signal against temperature, with Tm from the peak of the first derivative."""
import numpy as np
import matplotlib.pyplot as plt
from scipy.signal import savgol_filter

T = np.arange(25, 95.1, 0.5)                                                # °C
rng = np.random.default_rng(32)
def boltzmann(T, tm, w, lo=1000, hi=9000): return lo + (hi - lo) / (1 + np.exp((tm - T) / w))
curves = {"wild type": boltzmann(T, 58.2, 1.6), "variant A": boltzmann(T, 64.9, 1.8), "+ 1 mM ligand": boltzmann(T, 67.3, 1.5)}

fig, (a1, a2) = plt.subplots(2, 1, figsize=(4.4, 4.4), sharex=True, gridspec_kw={"height_ratios": [1.3, 1]})
for (name, y), col in zip(curves.items(), ["#0072B2", "#D55E00", "#009E73"]):
    y = y + rng.normal(0, 60, T.size)
    d = savgol_filter(y, 11, 3, deriv=1, delta=T[1] - T[0])                  # smoothed dF/dT
    tm = T[np.argmax(d)]
    a1.plot(T, y / 1000, color=col, lw=1.3, label=f"{name}, $T_m$ = {tm:.1f} °C")
    a2.plot(T, d, color=col, lw=1.3)
    a2.axvline(tm, color=col, ls=":", lw=0.8)
a1.set_ylabel("Fluorescence (×10$^3$)")
a1.legend(frameon=False, fontsize=7)
a2.set_ylabel("dF/dT")
a2.set_xlabel("Temperature (°C)")
fig.tight_layout()
fig.savefig("melt.png", dpi=600, bbox_inches="tight")
plt.show()
