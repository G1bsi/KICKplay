// node tools/mb3_lead.mjs N гонок json… — скільки разів змінюється лідер і який відрив
import fs from 'fs'; import { core } from './mb3_lib.mjs'; const [,,N0,R0,...F]=process.argv,N=+N0,C=core().MB2Core;
for(const f of F){const m=C.loadMap(JSON.parse(fs.readFileSync(f)));let ch=0,G=[0,0,0,0],late=0,win50=0,ft=0;
for(let sd=1;sd<=+R0;sd++){let s=sd;const rnd=()=>{s=(s*1103515245+12345)&0x7fffffff;return s/0x7fffffff};const S=C.createSim(Array.from({length:N},(_,i)=>'n'+i),m,rnd);C.openGate(S);let st=-1,stT=0,ld=-1,n=0,q=0,L50=-1;const th=[.3,.5,.7,.9];
for(let k=0;k<60*200&&S.firstFinishT==null;k++){C.step(S);let b=-1,b2=-1;for(let i=0;i<N;i++){if(!S.alive[i]||S.zone[i]!==1)continue;if(b<0||S.prog[i]>S.prog[b]){b2=b;b=i}else if(b2<0||S.prog[i]>S.prog[b2])b2=i}
if(b<0)continue;if(b!==st){st=b;stT=S.raceT}if(st!==ld&&S.raceT-stT>.3){if(ld>=0){n++;if(q>=2)late++}ld=st}while(q<4&&S.prog[b]>th[q]*m.len){if(b2>=0)G[q]+=S.prog[b]-S.prog[b2];if(q===1)L50=ld;q++}}
ch+=n;if(S.finishOrder[0]===L50)win50++;ft+=S.firstFinishT}
const r=+R0;console.log(f,'N',N,'змін',(ch/r).toFixed(1),'після 50%:',(late/r).toFixed(1),'відрив м на 30/50/70/90%:',G.map(g=>(g/r).toFixed(1)).join(' '),'лідер на 50% виграв',win50+'/'+r,'перший',(ft/r).toFixed(1))}
