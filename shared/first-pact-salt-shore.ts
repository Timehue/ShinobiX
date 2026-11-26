// East edge of the saltworks. Two rocky points enclose a shingle cove.
export function saltPanCoast(y:number){
    const north=(y-9.7)/2.5,south=(y-19.5)/2.1;
    return 37.45+6.7*Math.exp(-north*north)+3.2*Math.exp(-south*south);
}
