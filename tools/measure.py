import io,re,numpy as np
from scipy.io import wavfile
from multiprocessing import Pool
FS=44100
def load(b):
    fs,x=wavfile.read(io.BytesIO(b)); x=x.astype(float); x=x/(32768. if abs(x).max()>2 else 1)
    if x.ndim>1:x=x.mean(1)
    return fs,x
def f0(fr,fs,lo,hi):
    n=len(fr); X=np.fft.rfft(fr*np.hanning(n),2*n); X[int(3000*2*n/fs):]=0
    ac=np.fft.irfft(np.abs(X)**2)[:n]; w=np.fft.irfft(np.abs(np.fft.rfft(np.hanning(n),2*n))**2)[:n]
    ac=ac/ac[0]/(w/w[0]+1e-9); a,b=int(fs/hi),int(fs/lo)
    s=ac[a:b]; m=s.max()
    if m<0.6: return 0,m
    for i in range(1,len(s)-1):
        if s[i]>0.93*m and s[i]>=s[i-1] and s[i]>=s[i+1]:
            d=0.5*(s[i-1]-s[i+1])/(s[i-1]-2*s[i]+s[i+1]); return fs/(a+i+d),m
    return 0,m
def work(a):
    id,b=a
    m=re.match(r'^([fm]\d+)_(scales|arpeggios|long)_(.*)_([aeiou])$',id)
    if not m: return None
    s,k,st,v=m.groups()
    if not re.search(r'forte|piano|straight|vibrato',st): return None
    fs,x=load(b)
    if fs!=FS: return None
    lo,hi=(130,1200) if s[0]=='f' else (65,700)
    N=4096; H=1024 if k!='long' else 512
    win=np.hanning(N); rows=[]
    ref=np.sqrt(np.mean(x**2))
    for i in range(0,len(x)-N,H):
        fr=x[i:i+N]; r=np.sqrt(np.mean(fr**2))
        if r<0.12*ref: rows.append((i/fs,0,0,None)); continue
        f,c=f0(fr,fs,lo,hi)
        if not f: rows.append((i/fs,0,r,None)); continue
        P=np.abs(np.fft.rfft(fr*win))/ (N/4); hs=[]
        for h in range(1,41):
            fh=h*f
            if fh>12000: break
            j=int(round(fh*N/fs)); w=max(2,int(0.02*fh*N/fs)); w=min(w,int(.4*f*N/fs))
            hs.append(20*np.log10(np.sqrt((P[j-w:j+w+1]**2).sum()/1.5)+1e-9))
        rows.append((i/fs,f,r,np.array(hs,dtype='f4')))
    return id,s,k,st,v,H/fs,rows
