/** Existing native figures publish their already-computed ground point. Weak
 * keys disappear with the figure; consumers never need per-frame layout reads. */
type FigureGroundPosition = {col: number; row: number; scale?: number; moving?: boolean; pause?: {start: number; end: number}};
const positions=new WeakMap<HTMLElement,FigureGroundPosition>();
let readers=0;
export function observeFigureGroundPositions(){readers++;let active=true;return()=>{if(active){active=false;readers--;}};}
// Remember a newly mounted figure even if it comes to rest before the map connects.
export const publishFigureGroundPosition=(element:HTMLElement,position:FigureGroundPosition)=>{if(readers || !positions.has(element))positions.set(element,position);};
export const figureGroundPosition=(element:HTMLElement)=>positions.get(element);
