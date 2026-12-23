import {test} from 'node:test'
import assert from 'node:assert/strict'
import {payload} from '../app/payload.ts'
const data={noticeId:'3',eventId:'123'}
for(const [name,value] of Object.entries({
 fcm:{notification:{data}},hms:{remoteMessage:{data:JSON.stringify(data)}},
 extras:{extras:data},uri:{uriPage:'monday://notice/3?eventId=123'},
 local:{notification:{extra:data}},launch:{url:'monday://notice/3?eventId=123'}
})){
 test(name,()=>{assert.equal(payload(value).noticeId,3);assert.equal(payload(value).eventId,'123')})
}
test('reject arbitrary routes',()=>{
 for(const value of [null,'','https://server/3',{noticeId:0},{noticeId:'../1'},'{broken'])assert.equal(payload(value),undefined)
})
