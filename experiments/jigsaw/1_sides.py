# Usage: python3 1_sides.py picture.png, then 2_match.py, then 3_build.py. Traces every piece and splits its outline into four sides.
# Written for one picture: a 12 x 12 blank jigsaw, laid out in rows A-L and 1-12 on black.
import cv2,numpy as np,itertools,pickle,sys
from skimage.measure import find_contours
G=cv2.imread(sys.argv[1],0).astype(float); n,l,st,ce=cv2.connectedComponentsWithStats((G>110).astype('u1')); P=[]
def resample(c,m):
    d=np.r_[0,np.cumsum(np.hypot(*np.diff(c,axis=0).T))]; t=np.linspace(0,d[-1],m); return np.c_[np.interp(t,d,c[:,0]),np.interp(t,d,c[:,1])],d[-1]
for i in range(1,n):
    x,y,w,h,a=st[i]
    if a<1000: continue
    pad=5; S=G[y-pad:y+h+pad,x-pad:x+w+pad].copy(); L=l[y-pad:y+h+pad,x-pad:x+w+pad]; other=cv2.dilate(((L!=i)&(L>0)).astype('u1'),np.ones((5,5)))>0; S[other]=0
    c=max(find_contours(S,115),key=len)[:,::-1]+[x-pad,y-pad]; m=int(np.hypot(*np.diff(c,axis=0).T).sum()/.25); c,_=resample(c,m+1); c=c[:-1]
    if np.sum(c[:,0]*np.roll(c[:,1],-1)-np.roll(c[:,0],-1)*c[:,1])<0: c=c[::-1]      # clockwise on screen (y down)
    P.append(dict(c=c,cen=c.mean(0),ctr=ce[i]))
xs=sorted(p['ctr'][0] for p in P); ys=sorted(p['ctr'][1] for p in P)
col=np.array([np.mean(xs[k*12:k*12+12]) for k in range(12)]); row=np.array([np.mean(ys[k*12:k*12+12]) for k in range(12)])
for p in P: p['name']='ABCDEFGHIJKL'[abs(col-p['ctr'][0]).argmin()]+str(abs(row-p['ctr'][1]).argmin()+1)
assert len({p['name'] for p in P})==144
def corners(c):
    m=len(c); k=16   # 4 px arms
    a=c-np.roll(c,k,0); b=np.roll(c,-k,0)-c; ang=np.degrees(np.arctan2(a[:,0]*b[:,1]-a[:,1]*b[:,0],(a*b).sum(1)))      # + = convex
    cand=[i for i in range(m) if ang[i]>45 and ang[i]==max(ang[(i+np.arange(-10,11))%m])]
    best=None
    for q in itertools.combinations(cand,4):
        X=c[list(q)]; e=np.roll(X,-1,0)-X; L=np.hypot(*e.T)
        if L.min()<24 or L.max()>58: continue
        t=np.degrees(np.arccos(np.clip([-(e[j-1]@e[j])/L[j-1]/L[j] for j in range(4)],-1,1))); s=np.abs(t-90).sum()/8+np.abs(ang[list(q)]-90).sum()/40+(L.max()/L.min()-1)*4+abs(L.mean()-40)*.25
        if best is None or s<best[0]: best=(s,q,L)
    return best,cand
bad=[]
for p in P:
    b,cand=corners(p['c']); p['score'],p['q'],p['L']=b; c=p['c']; p['sides']=[]
    for j in range(4):
        i0,i1=p['q'][j],p['q'][(j+1)%4]; s=c[np.arange(i0,i1+1 if i1>i0 else i1+len(c)+1)%len(c)]; u=(s[-1]-s[0])/np.hypot(*(s[-1]-s[0])); off=(s-s[0])@np.array([u[1],-u[0]]); d=off[np.abs(off).argmax()]; p['sides'].append(dict(pts=s,dev=d,kind='flat' if abs(d)<3 else 'tab' if d>0 else 'hole'))
import collections
K=collections.Counter(tuple(sorted(collections.Counter(s['kind'] for s in p['sides']).items())) for p in P); print(K); f=collections.Counter(sum(s['kind']=='flat' for s in p['sides']) for p in P); print('flats per piece',f,'tabs',sum(s['kind']=='tab' for p in P for s in p['sides']),'holes',sum(s['kind']=='hole' for p in P for s in p['sides']))
print('corner pieces',[p['name'] for p in P if sum(s['kind']=='flat' for s in p['sides'])==2]); print('worst corner fits',sorted((round(p['score'],1),p['name']) for p in P)[-8:]); d=sorted(abs(s['dev']) for p in P for s in p['sides']); print('dev near cut',[round(x,2) for x in d if x<9][-12:],[round(x,1) for x in d if x>=3][:5]); print('side len',np.percentile([L for p in P for L in p['L']],[0,5,50,95,100]))
pickle.dump(P,open('P.pkl','wb'))
