import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const E=require('../engine.js');
const assert=(x,m)=>{if(!x)throw new Error(m);};
const hand=(s)=>s.split(' ');
const score=(s)=>E.evaluate7(hand(s));
const cases=[
 ['As Ks Qs Js Ts 2d 3c',8],['As Ah Ad Ac Ks 2d 3c',7],
 ['As Ah Ad Ks Kh Kd 3c',6],['As Js 8s 5s 2s Kd 3c',5],
 ['As 2d 3c 4h 5s Kd Qc',4],['As Ah Ad Ks Qh 2d 3c',3],
 ['As Ah Ks Kh Qs 2d 3c',2],['As Ah Ks Qh Js 2d 3c',1],
 ['As Kd Qh Js 9c 4d 2s',0]
];
for(const [cards,cat] of cases)assert(score(cards).category===cat,'Categoría incorrecta: '+cards);
assert(score('As 2d 3c 4h 5s Kd Qc').score<score('2s 3d 4c 5h 6s Kd Qc').score,'La escalera wheel debe perder ante 6-high');
assert(E.compare(score('As Ad Kc Qh 7s 2d 3c'),score('Ah Ac Qc Jh 7d 2s 3h'))>0,'Kicker de pareja incorrecto');
assert(E.compare(score('As Ad Kc Qh 7s 2d 3c'),score('Ah Ac Kd Qd 7h 2s 3c'))===0,'Empate incorrecto');
const sim=(a,b,seed)=>E.equity(hand(a),[{cards:hand(b),weight:1}],[],20000,seed);
const aa=sim('As Ah','Ks Kh',17),aks=sim('As Ks','Qh Qd',18),weak=sim('7s 2h','As Ah',19);
console.log('Equity AA vs KK:',(aa*100).toFixed(2)+'%','AKs vs QQ:',(aks*100).toFixed(2)+'%','72o vs AA:',(weak*100).toFixed(2)+'%');
assert(aa>=.80&&aa<=.84,'AA vs KK fuera de 80–84%');
assert(aks>=.44&&aks<=.49,'AKs vs QQ fuera de 44–49%');
assert(weak>=.10&&weak<=.14,'72o vs AA fuera de 10–14%');
const scoreAction=(frequency,max)=>max?Math.round(100*frequency/max):0;
assert(scoreAction(1,1)===100&&scoreAction(.3,.7)===43&&scoreAction(0,.7)===0,'Puntuación preflop');
const seededA=E.deal(42),seededB=E.deal(42);
assert(JSON.stringify(seededA)===JSON.stringify(seededB),'El reparto con semilla debe ser determinista');
assert(new Set(seededA.deck).size===52,'La baraja debe contener 52 cartas únicas');
// Tres parejas: KK QQ JJ + 2 → dobles parejas K-Q con kicker J (no el 2)
const threePairs=E.evaluate7(['Kh','Kd','Qs','Qc','Jh','Jd','2c']);
assert(threePairs.category===2&&threePairs.kickers.join()==='13,12,11','Con tres parejas el kicker debe ser la tercera pareja');
const beatsKicker=E.compare(E.evaluate7(['Kh','Kd','Qs','Qc','Jh','Jd','2c']),E.evaluate7(['Kh','Kd','Qs','Qc','Th','3d','2c']));
assert(beatsKicker>0,'K-Q con kicker J debe ganar a K-Q con kicker T');
// Equity de las 169 manos contra un rango en un board (tabla de equity postflop)
const board=['7s','2d','9h'];
const villain=E.expandChart({AA:{raise:1},KK:{raise:1},AKs:{raise:1}},board);
const q=E.classEquities(villain,board,160,3);
assert(Object.keys(q).length===169,'deben salir las 169 manos (ninguna está bloqueada del todo con 3 cartas distintas)');
assert(q.AA>0.8,'AA contra KK/AKs/AA debe ser favorita: '+q.AA);
assert(q.QQ>0.15&&q.QQ<0.4,'QQ gana a AKs pero pierde contra AA y KK: '+q.QQ);
assert(q['72o']>0.65,'dobles parejas en 7-2-9: '+q['72o']);
assert(q['22']>0.85,'trío de doses: '+q['22']);
// Con un board de río completo una mano sin combinaciones posibles no aparece
const river=['As','Ah','Ad','Kc','Kd'];
const qr=E.classEquities(E.expandChart({QQ:{raise:1}},river),river,40,1);
assert(qr.AA===undefined&&qr.AKs===undefined&&qr.AKo!==undefined,'AA y AKs son imposibles con tres Ases y dos Reyes en la mesa (AKo sí: el As que queda con un Rey)');
console.log('✔ Motor validado: categorías, wheel, kickers, empates, equity Monte Carlo y equity por mano contra un rango');
