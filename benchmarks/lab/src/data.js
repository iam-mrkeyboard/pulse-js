const A=["pretty","large","big","small","tall","short","long","handsome","plain","quaint","clean","elegant","easy","angry","crazy","helpful"],C=["red","yellow","blue","green","pink","brown","purple","white","black","orange"],N=["table","chair","house","bbq","desk","car","pony","cookie","sandwich","burger","pizza","mouse","keyboard"];
let id=1,seed=1; const r=(m)=>(seed=(seed*16807)%2147483647)%m;
export const build=(n)=>Array.from({length:n},()=>({id:id++,label:A[r(16)]+' '+C[r(10)]+' '+N[r(13)]}));
