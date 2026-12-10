// Fixed-point line amounts and VAT rounding shared by layout, XML and signing.
export const fourDecimal = value => /^\d{1,9}(?:\.\d{1,4})?$/.test(String(value).trim());
function integer4(value) {
  if(!fourDecimal(value))throw Error('Amounts and quantities must use at most four decimal places.');
  const [whole,fraction='']=String(value).trim().split('.');
  return BigInt(whole)*10000n+BigInt(fraction.padEnd(4,'0'));
}
const round = (numerator,denominator) => (numerator + denominator/2n)/denominator;
export const centsNumber = value => Number(value)/100;
export const centsString = value => (value/100n)+'.'+(value%100n).toString().padStart(2,'0');
export function lineNetCents(qty,unitPrice,priceBaseQuantity=1){
  const base=integer4(priceBaseQuantity);
  if(base<=0n)throw Error('Price base quantity must be positive.');
  return round(integer4(qty)*integer4(unitPrice),100n*base);
}
export function calculateAmounts(lines){
  let net=0n,tax=0n;const bases=new Map();
  const lineAmounts=lines.map(line=>{
    const value=lineNetCents(line.quantity,line.unitPrice,line.priceBaseQuantity),rate=Number(line.taxRate);
    net+=value;bases.set(rate,(bases.get(rate)||0n)+value);return value;
  });
  const groups=[...bases].map(([rate,taxable])=>{
    const groupTax=round(taxable*integer4(rate),1000000n);
    tax+=groupTax;return {rate,taxable,tax:groupTax};
  });
  return {net,tax,gross:net+tax,lineAmounts,groups};
}
