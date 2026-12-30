"""made-up structures: a B-DNA duplex, a poly-alanine with helix and strand and loop, a trajectory of it, CA only, damaged"""
import math,random
def pdb(rows,extra=""):
    o=[]; 
    for i,(het,name,resn,ch,resi,x,y,z,el) in enumerate(rows,1): o.append(f"{'HETATM' if het else 'ATOM  '}{i%100000:5d} {name:<4s} {resn:>3s} {ch}{resi:4d}    {x:8.3f}{y:8.3f}{z:8.3f}  1.00{20+resi%50:6.2f}          {el:>2s}")
    return extra+"\n".join(o)+"\nTER\nEND\n"
def dna(seq="CGCGAATTCGCGTTAACC"):
    comp=dict(zip("ACGT","TGCA")); rows=[]; n=len(seq)
    # cylinder coordinates of B-DNA (radius, angle, height) of one strand
    A={"P":(8.91,95.2,2.08),"O5'":(7.73,88.0,1.83),"C5'":(7.7,79.8,2.77),"C4'":(7.59,69.9,2.04),"O4'":(6.22,66.0,1.83),"C3'":(8.2,69.9,.64),"O3'":(8.75,60.4,.0),"C2'":(7.04,73.2,-.24),"C1'":(5.86,67.4,.47)}
    pur={"N9":(4.63,76.6,.42),"C8":(4.84,93.0,.5),"C4":(3.38,67.5,.3),"N1":(1.4,44.0,.0),"C6":(1.87,90.0,.1),"C2":(2.8,37.0,.1)}; pyr={"N1":(4.63,76.6,.42),"C2":(3.8,60.0,.3),"N3":(2.3,63.0,.1),"C4":(2.1,95.0,.1),"C6":(4.6,93.0,.4)}
    for s,ch in ((1,"A"),(-1,"B")):
        S=seq if s>0 else "".join(comp[c] for c in reversed(seq))
        for i,c in enumerate(S):
            k=n-1-i if s>0 else i
            for nm,(r,a,z) in {**A,**(pur if c in "AG" else pyr)}.items():
                if nm=="P" and i==0: continue
                t=math.radians(s*a+36*k); rows.append((0,nm,"D"+c,ch,i+1,r*math.cos(t),r*math.sin(t),s*z+3.38*k,nm[0]))
    return pdb(rows)
def place(a,b,c,r,th,ph):
    sub=lambda p,q:[p[i]-q[i] for i in range(3)]; cr=lambda p,q:[p[1]*q[2]-p[2]*q[1],p[2]*q[0]-p[0]*q[2],p[0]*q[1]-p[1]*q[0]]; un=lambda p:[x/math.sqrt(sum(y*y for y in p)) for x in p]
    bc=un(sub(c,b)); n=un(cr(sub(b,a),bc)); m=cr(n,bc); d=[-r*math.cos(th),r*math.sin(th)*math.cos(ph),r*math.sin(th)*math.sin(ph)]
    return [c[i]+bc[i]*d[0]+m[i]*d[1]+n[i]*d[2] for i in range(3)]
def chain(ss,wob=0,seed=1,ca=False,ch="A"):
    R=math.radians; random.seed(seed); at=[[0,0,0],[1.46,0,0],[2.0,1.42,0]]; rows=[]; N,CA,C=at; o=[]
    ang={"h":(-60,-45),"s":(-120,135),"c":(-75,150)}
    for i,s in enumerate(ss):
        ph,ps=ang[s]; 
        if s=="c": ph+=random.uniform(-40,40); ps+=random.uniform(-70,70)
        ps+=wob*math.sin(i*.7+wob); 
        O=place(N,CA,C,1.23,R(120.5),R(ps+180)); 
        for nm,p in (("N",N),("CA",CA),("C",C),("O",O)):
            if not ca or nm=="CA": rows.append((0,nm,"ALA",ch,i+1,*p,nm[0]))
        n2=place(N,CA,C,1.33,R(116.5),R(ps)); ca2=place(CA,C,n2,1.46,R(122),R(180)); nx=ang[ss[i+1]][0] if i+1<len(ss) else -60; c2=place(C,n2,ca2,1.52,R(111),R(nx)); N,CA,C=n2,ca2,c2
    H=""; i=0; k=1
    while i<len(ss):
        j=i
        while j<len(ss) and ss[j]==ss[i]: j+=1
        if ss[i]=="h": H+=f"HELIX  {k:3d} {k:3d} ALA {ch} {i+1:4d}  ALA {ch} {j:4d}  1{'':30s}{j-i:5d}\n"; k+=1
        if ss[i]=="s": H+=f"SHEET  {k:3d}   A 1 ALA {ch}{i+1:4d}  ALA {ch}{j:4d}  0\n"; k+=1
        i=j
    return rows,H
SS="cc"+"h"*18+"cccc"+"s"*8+"ccc"+"s"*7+"cccc"+"h"*10+"cc"
def prot(**k): r,h=chain(SS,**k); return pdb(r,h)
def traj(n=12):
    out=[]
    for m in range(n): r,h=chain(SS,wob=m*1.2); out.append(f"MODEL     {m+1:4d}\n"+pdb(r).replace("END\n","ENDMDL\n"))
    return h+"".join(out)+"END\n"
def big(n=30):
    rows=[]; H=""
    for k in range(n):
        r,h=chain(SS,seed=k+1,ch="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"[k]); dx,dy=(k%6)*40,(k//6)*40; rows+=[(a,b,c,d,e,x+dx,y+dy,z,f) for a,b,c,d,e,x,y,z,f in r]; H+=h
    return pdb(rows,H)
if __name__=="__main__":
    import sys,pathlib
    d=pathlib.Path(sys.argv[1]); d.mkdir(exist_ok=True)
    (d/"dna.pdb").write_text(dna()); (d/"prot.pdb").write_text(prot()); (d/"traj.pdb").write_text(traj()); (d/"ca.pdb").write_text(prot(ca=True)); (d/"big.pdb").write_text(big())
    t=prot().split("\n"); (d/"holes.pdb").write_text("\n".join(l for i,l in enumerate(t) if not (l[13:16]=="CA " and i%9==0) and not (l[:4]=="ATOM" and l[22:26].strip() in("12","13","30"))))
