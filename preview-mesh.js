/* Display-only buffers. Never used as conversion input. */
(function(root){
'use strict';
function buildBuffers(count,getCoord,sourceTriangles,skipped){
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 for(let t=0;t<count;t++)for(let i=0;i<3;i++)for(let k=0;k<3;k++){
  const v=getCoord(t,i,k);
  if(!Number.isFinite(v))throw Error('Tọa độ preview không hợp lệ.');
  min[k]=Math.min(min[k],v);max[k]=Math.max(max[k],v);
 }
 const size=max.map((v,k)=>v-min[k]),center=min.map((v,k)=>v+size[k]/2),radius=Math.hypot(...size)/2;
 if(!(radius>0))throw Error('Mô hình không có kích thước để hiển thị.');
 // Normalize before Float32 conversion, preserving detail far from the origin.
 const positions=new Float32Array(count*9),normals=new Float32Array(count*9),edges=new Float32Array(count*18);
 let offset=0,line=0;
 for(let t=0;t<count;t++){
  const p=[[0,0,0],[0,0,0],[0,0,0]];
  for(let i=0;i<3;i++)for(let k=0;k<3;k++)p[i][k]=getCoord(t,i,k);
  const a=p[1].map((v,k)=>v-p[0][k]),b=p[2].map((v,k)=>v-p[0][k]);
  const n=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],len=Math.hypot(...n);
  const q=p.map(v=>v.map((x,k)=>(x-center[k])/radius));
  for(let i=0;i<3;i++)for(let k=0;k<3;k++){positions[offset]=q[i][k];normals[offset++]=len?n[k]/len:0;}
  for(const [i,j] of [[0,1],[1,2],[2,0]])for(const v of [q[i],q[j]])for(const x of v)edges[line++]=x;
 }
 return {positions,normals,edges,bounds:{min,max,size,center,radius},triangles:count,sourceTriangles,skipped};
}
function build(parsed){
 const triangles=parsed.triangles,count=triangles.length;
 if(!count||count>20000)throw Error('Preview chỉ hỗ trợ tối đa 20.000 tam giác.');
 return buildBuffers(count,(t,i,k)=>triangles[t][i][k],parsed.total,parsed.skipped);
}
function buildFromFlat(coords,count,maxTriangles=200000){
 if(!count||count>maxTriangles||!coords||coords.length<count*9)throw Error('Lưới STEP không hợp lệ để hiển thị.');
 return buildBuffers(count,(t,i,k)=>coords[t*9+i*3+k],count,0);
}
const api={build,buildFromFlat};if(typeof module==='object'&&module.exports)module.exports=api;root.PreviewMesh=api;
})(typeof self==='object'?self:globalThis);
