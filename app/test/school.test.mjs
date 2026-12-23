import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {forGroup,searchStops,arrivalGroups,forecasts,dayKey,midnight,shift} from '../app/school.ts'
const stops=JSON.parse(readFileSync(new URL('../app/stations.json',import.meta.url)))
test('обе стороны школы без совпадений по части ID',()=>{
 for(const term of ['№15','школа 15','Школа № 15'])assert.deepEqual(searchStops(stops,term).map(x=>x.id).sort((a,b)=>a-b),[46,138])
 assert.deepEqual(searchStops(stops,'школа 15 в сторону пр. мира').map(x=>x.id),[138])
})
test('только выбранные рейсы и отсчёт по времени ответа',()=>{
 const rows=[30,120,240].map((s,i)=>({routeNumber:i===2?'32':'18',arrivalTimeInSec:s,stationId:46,whereGo:'А'}))
 const f=forecasts(rows,46,1000)
 assert.deepEqual(arrivalGroups(f,['18'],1000)[0].minutes,[1,2])
 assert.deepEqual(arrivalGroups(f,['18'],61000)[0].minutes,[1])
 assert.deepEqual(arrivalGroups(f,['18'],150000),[])
 assert.equal(forecasts(rows,138,1000).length,0)
})
test('подгруппа и общие пары в Сургуте',()=>{
 const rows=[1,2,0].map((part,i)=>({group:'419',part,number:4-i}))
 assert.deepEqual(forGroup(rows,'419',2).map(x=>x.number),[2,3])
 assert.equal(dayKey(midnight('2026-12-21')-1),'2026-12-20')
 assert.equal(shift('2026-12-31',1),'2027-01-01')
})
