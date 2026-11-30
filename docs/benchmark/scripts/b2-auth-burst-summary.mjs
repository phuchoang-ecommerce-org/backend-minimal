#!/usr/bin/env node
import { createReadStream, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const dir=process.argv[2];
if(!dir) throw new Error('Usage: b2-auth-burst-summary.mjs <result-dir>');
const refresh=[];
const drops=[];
const authDurations=[];
for await(const line of createInterface({input:createReadStream(`${dir}/raw.json`)})){
  let row;try{row=JSON.parse(line);}catch{continue;}
  if(row.type!=='Point'||!row.data?.time)continue;
  const time=Date.parse(row.data.time);
  if(row.metric==='b2_auth_refresh')refresh.push({time,requests:row.data.value});
  if(row.metric==='dropped_iterations')drops.push(time);
  if(row.metric==='http_req_duration'&&row.data.tags?.stage==='auth')authDurations.push({time,ms:row.data.value});
}
const timestamps=(values)=>({firstUtc:values.length?new Date(Math.min(...values)).toISOString():null,
  lastUtc:values.length?new Date(Math.max(...values)).toISOString():null});
const refreshTimes=refresh.map((row)=>row.time);
refresh.sort((a,b)=>a.time-b.time);
let maxAuthRequestsAny60s=0;
for(let left=0,right=0,requests=0;right<refresh.length;right++){
  requests+=refresh[right].requests;
  while(refresh[right].time-refresh[left].time>60000){requests-=refresh[left].requests;left++;}
  maxAuthRequestsAny60s=Math.max(maxAuthRequestsAny60s,requests);
}
const windowStart=refreshTimes.length?Math.min(...refreshTimes)-5000:null;
const windowEnd=refreshTimes.length?Math.max(...refreshTimes)+5000:null;
const report={refreshEvents:refresh.length,refreshAuthRequests:refresh.reduce((sum,row)=>sum+row.requests,0),
  refreshWindow:timestamps(refreshTimes),refreshSpanSeconds:refreshTimes.length?(Math.max(...refreshTimes)-Math.min(...refreshTimes))/1000:null,
  maxRefreshAuthRequestsAny60s:maxAuthRequestsAny60s,
  totalDroppedArrivals:drops.length,dropsInRefreshWindow:drops.filter((time)=>time>=windowStart&&time<=windowEnd).length,
  droppedWindow:timestamps(drops),authHttpSamplesInRefreshWindow:authDurations.filter((row)=>row.time>=windowStart&&row.time<=windowEnd).length,
  maximumAuthDurationMs:authDurations.length?Math.max(...authDurations.map((row)=>row.ms)):null,
  interpretation:'Temporal overlap; causality requires corrected workload comparison'};
writeFileSync(`${dir}/auth-burst-summary.json`,`${JSON.stringify(report,null,2)}\n`,{mode:0o600});
process.stdout.write(`${JSON.stringify(report)}\n`);
