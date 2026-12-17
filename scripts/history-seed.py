# Builds data/history/ (the history that ships with the app) from an app export: python3 scripts/history-seed.py  (edit the paths at the top)
import json, gzip, numpy as np, pandas as pd, os
F=json.load(open('/tmp/data/h3.json')); out='/tmp/seed'
SEC={'5':300,'15':900,'60':3600,'240':14400,'1440':86400}
def enc(b,dg):
    m=10**dg; t=[]; o=[]; prev_t=None; prev_c=None
    for x in b:
        ti=int(x[0]); p=[int(round(v*m)) for v in x[1:]]
        t.append(ti-prev_t if prev_t is not None else ti); prev_t=ti
        c0=prev_c if prev_c is not None else 0
        o.append([p[0]-c0,p[1]-p[0],p[0]-p[2],p[3]-p[0]]); prev_c=p[3]
    return {'v':1,'dg':dg,'dt':t,'p':[v for r in o for v in r]}
tot=0; man={}
for mk,s in F['syms'].items():
    dg=s['digits']
    b5=pd.DataFrame(F['data'][mk+':5'],columns=['t','o','h','l','c']); b5.index=pd.to_datetime(b5.t,unit='s',utc=True)
    for tf in ['5','15','60','240','1440']:
        nat=F['data'].get(mk+':'+tf,[])
        b=nat
        if tf in('15','60','240'):
            a=b5.resample(f'{SEC[tf]}s').agg({'t':'first','o':'first','h':'max','l':'min','c':'last'}).dropna()
            a['t']=((a.index-pd.Timestamp(0,tz='UTC'))//pd.Timedelta(seconds=1)).astype('int64')
            ag=a[['t','o','h','l','c']].values.tolist()
            if not nat or ag[0][0] < nat[0][0]-SEC[tf]*50:
                # keep native bars where present, aggregated bars before them
                first=nat[0][0] if nat else 1e18
                b=[x for x in ag if x[0]<first]+nat
        d=enc(b,dg); raw=json.dumps(d,separators=(',',':')).encode()
        fn=f'{mk}_{tf}.json.gz'; gz=gzip.compress(raw,9); open(os.path.join(out,fn),'wb').write(gz); tot+=len(gz)
        man[mk+':'+tf]=[fn,len(b),int(b[0][0]),int(b[-1][0]),len(gz)]
json.dump({'at':F['at'],'src':'cTrader (Pepperstone), bid prices','files':man},open(os.path.join(out,'index.json'),'w'),indent=0)
print('total MB',round(tot/1048576,2)); 
for k,v in man.items(): print(k,v[1],round(v[4]/1024),'KB')
