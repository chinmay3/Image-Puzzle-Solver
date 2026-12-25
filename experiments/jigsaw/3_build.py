# Joins the surest fits first, checks that all the others agree, and draws jigsaw_solved.png.
import pickle,numpy as np,cv2; from PIL import Image,ImageDraw,ImageFont; from scipy.optimize import least_squares
P=pickle.load(open('P.pkl','rb')); T,H,F,_=pickle.load(open('M.pkl','rb')); s=np.sort(F,1); q=s[:,0]/s[:,1]; L=[(q[i],T[i],H[F[i].argmin()],s[i,0]) for i in np.argsort(q)]
# surest first, like Kruskal: groups of (row, col, turn); side k of a piece with turn t faces (k+t)%4, 0 up 1 right 2 down 3 left
D=[(-1,0),(0,1),(1,0),(0,-1)]; cl={i:{i:(0,0,0)} for i in range(144)}; of=list(range(144)); join=skip=bad=0
def turn(v,h):
    r,c,t=v
    for _ in range(h): r,c=c,-r
    return r,c,(t+h)%4
for _,(a,i),(b,j),_f in L:
    A,B=of[a],of[b]; ra,ca,ta=cl[A][a]; d=(i+ta)%4
    if A==B:
        rb,cb,tb=cl[A][b]; ok=(rb,cb)==(ra+D[d][0],ca+D[d][1]) and (j+tb)%4==(d+2)%4; skip+=1; bad+=not ok; continue
    h=(d+2-j-cl[B][b][2])%4; N={p:turn(v,h) for p,v in cl[B].items()}; dr=ra+D[d][0]-N[b][0]; dc=ca+D[d][1]-N[b][1]; N={p:(r+dr,c+dc,t) for p,(r,c,t) in N.items()}
    if {v[:2] for v in N.values()}&{v[:2] for v in cl[A].values()}: bad+=1; continue
    cl[A].update(N); del cl[B]; join+=1
    for p in N: of[p]=A
g=max(cl.values(),key=len); r0=min(v[0] for v in g.values()); c0=min(v[1] for v in g.values()); g={p:(r-r0,c-c0,t) for p,(r,c,t) in g.items()}
print('joins',join,'extra links that agree',skip-0-bad,'disagree',bad,'groups',len(cl),'size',1+max(v[0] for v in g.values()),'x',1+max(v[1] for v in g.values()))
k0=next(p for p,v in g.items() if v[:2]==(0,0)); 
fl=all(((r+D[(k+t)%4][0]) in (-1,12) or (c+D[(k+t)%4][1]) in (-1,12))==(P[p]['sides'][k]['kind']=='flat') for p,(r,c,t) in g.items() for k in range(4)); print('straight sides exactly on the outside:',fl)
grid=[['']*12 for _ in range(12)]
for p,(r,c,t) in g.items(): grid[r][c]=P[p]['name']
print('\n'.join(' '.join('%4s'%x for x in r) for r in grid)); pickle.dump((g,grid),open('g.pkl','wb'))
# exact places: turn and shift of every piece so that all joins sit together
def rs(c,m):
    d=np.r_[0,np.cumsum(np.hypot(*np.diff(c,axis=0).T))]; t=np.linspace(0,d[-1],m); return np.interp(t,d,c[:,0])+1j*np.interp(t,d,c[:,1])
z=lambda X:X[:,0]+1j*X[:,1]; cen=[complex(*p['cen']) for p in P]; E=[(a,b,rs(P[a]['sides'][i]['pts'],24)[2:-2]-cen[a],rs(P[b]['sides'][j]['pts'][::-1],24)[2:-2]-cen[b]) for _,(a,i),(b,j),_f in L]
x0=np.zeros((144,3))
for p,(r,c,t) in g.items(): u=P[p]['sides'][(1-1-t)%4]['pts']; v=u[-1]-u[0]; x0[p]=[-np.arctan2(v[1],v[0]),c*41,r*41]     # its top side should run left to right
def pos(x): x=x.reshape(144,3); return np.exp(1j*x[:,0]),x[:,1]+1j*x[:,2]
def err(x):
    R,t=pos(x); o=[]
    for a,b,u,v in E: e=(u*R[a]+t[a])-(v*R[b]+t[b]); o+=[e.real,e.imag]
    return np.r_[np.concatenate(o),x[:3]*1e-3]
import scipy.sparse as sp; M=sp.lil_matrix((len(err(x0.ravel())),432),dtype=int); w=0
for a,b,u,v in E:
    for q_ in (a,b): M[w:w+2*len(u),3*q_:3*q_+3]=1
    w+=2*len(u)
M[w:,:3]=1; r=least_squares(err,x0.ravel(),jac_sparsity=M,x_scale='jac',max_nfev=60); R,t=pos(r.x); print('all joins together, rms px %.3f'%np.sqrt(2*np.mean(r.fun[:-3]**2)))
Z=8; pts=[(z(p['c'])-cen[i])*R[i]+t[i] for i,p in enumerate(P)]; al=np.concatenate(pts); lo=complex(al.real.min(),al.imag.min()); W,Hh=int((al.real.max()-lo.real)*Z)+121,int((al.imag.max()-lo.imag)*Z)+121
cov=np.zeros((Hh,W),'u1'); I=np.zeros((Hh,W,3),'u1')
for i,c in enumerate(pts): m=np.zeros((Hh,W),'u1'); v=np.round(np.c_[(c-lo).real,(c-lo).imag]*Z+60).astype(int); cv2.fillPoly(m,[v],1); cov+=m; I[m>0]=(232,232,232) if sum(g[i][:2])%2 else (205,212,220)
for c in pts: cv2.polylines(I,[np.round(np.c_[(c-lo).real,(c-lo).imag]*Z+60).astype(int)],True,(40,40,40),2,cv2.LINE_AA)
al2=np.zeros((Hh,W),'u1'); 
for c in pts: cv2.fillPoly(al2,[np.round(np.c_[(c-lo).real,(c-lo).imag]*Z+60).astype(int)],1)
ins=cv2.morphologyEx(al2,cv2.MORPH_CLOSE,np.ones((41,41))); print('gaps %.2f%%  overlap %.2f%%'%(100*(1-al2[ins>0].mean()),100*(cov>1).sum()/ins.sum()))
J=Image.fromarray(I); d=ImageDraw.Draw(J); f=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',58)
for i,p in enumerate(P): q_=(t[i]-lo)*Z; d.text((q_.real+60,q_.imag+60),p['name'],font=f,fill=(20,60,140),anchor='mm')
J=J.resize((1800,round(1800*Hh/W)),Image.LANCZOS); J.save('jigsaw_solved.png'); print(J.size)
