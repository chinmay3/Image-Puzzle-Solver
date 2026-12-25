# Slides and turns every bump onto every hole, and measures how well they fit.
import pickle,numpy as np,time
from scipy.spatial import cKDTree
P=pickle.load(open('P.pkl','rb')); t0=time.time()
def rs(c,m):
    d=np.r_[0,np.cumsum(np.hypot(*np.diff(c,axis=0).T))]; t=np.linspace(0,d[-1],m); return np.c_[np.interp(t,d,c[:,0]),np.interp(t,d,c[:,1])]
T=[(i,j) for i,p in enumerate(P) for j,s in enumerate(p['sides']) if s['kind']=='tab']; H=[(i,j) for i,p in enumerate(P) for j,s in enumerate(p['sides']) if s['kind']=='hole']; n=160
A=np.stack([rs(P[i]['sides'][j]['pts'],n) for i,j in T]); B=np.stack([rs(P[i]['sides'][j]['pts'][::-1],n) for i,j in H]); A-=A.mean(1,keepdims=True); B-=B.mean(1,keepdims=True)
z=lambda X:X[...,0]+1j*X[...,1]; a,b=z(A),z(B); C=np.abs(a.conj()@b.T); rough=np.sqrt(np.maximum((np.abs(a)**2).sum(1)[:,None]+(np.abs(b)**2).sum(1)[None]-2*C,0)/n)     # best turn, point by point
fine=np.full(rough.shape,np.nan); KB=[cKDTree(rs(x,640)) for x in B]
def fit(i,j):   # let the curves slide and turn until they sit on each other, ignoring the very ends
    p=a[i][6:-6]; c=(a[i].conj()*b[j]).sum(); p=p*c/abs(c); q0=KB[j]
    for _ in range(25):
        d,k=q0.query(np.c_[p.real,p.imag]); t=q0.data[k]; t=t[:,0]+1j*t[:,1]; pm,tm=p.mean(),t.mean(); c=((p-pm).conj()*(t-tm)).sum(); p=(p-pm)*c/abs(c)+tm
    d,_=q0.query(np.c_[p.real,p.imag]); return np.sqrt((d**2).mean())
for i in range(len(T)):
    for j in np.argsort(rough[i])[:40]: fine[i,j]=fit(i,j)
for j in range(len(H)):
    for i in np.argsort(rough[:,j])[:40]:
        if np.isnan(fine[i,j]): fine[i,j]=fit(i,j)
for i,(p,_) in enumerate(T):
    for j,(q,_) in enumerate(H):
        if p==q: fine[i,j]=np.nan
F=np.where(np.isnan(fine),9,fine); s=np.sort(F,1); print('best fit px, percentiles',np.round(np.percentile(s[:,0],[0,10,50,90,100]),3)); print('2nd best',np.round(np.percentile(s[:,1],[0,10,50,90,100]),3)); r=s[:,0]/s[:,1]; print('best/2nd <.5:',(r<.5).sum(),'<.7:',(r<.7).sum(),'<.9',(r<.9).sum(),'of',len(r))
bi=F.argmin(1); bj=F.argmin(0); print('both sides pick each other:',sum(bj[bi[i]]==i for i in range(len(T))),'of 264'); print('time',time.time()-t0)
pickle.dump((T,H,F,rough),open('M.pkl','wb'))
