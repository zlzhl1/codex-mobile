import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approvalResult, imageType, equal } from '../lib/security.mjs';

test('an approval response cannot silently grant session or policy changes',()=>{
  const request={method:'item/commandExecution/requestApproval',params:{availableDecisions:['accept','decline']}};
  assert.deepEqual(approvalResult(request,{decision:'accept'}),{decision:'accept'});
  for(const decision of ['acceptForSession',{acceptWithExecpolicyAmendment:{execpolicy_amendment:['powershell']}}])assert.throws(()=>approvalResult(request,{decision}));
  assert.throws(()=>approvalResult({...request,params:{availableDecisions:['decline']}},{decision:'accept'}));
});
test('permissions are restricted to the actual request and this turn',()=>{
  const permissions={fileSystem:{write:['D:\\test']},network:{enabled:true}};
  const request={method:'item/permissions/requestApproval',params:{permissions}};
  assert.deepEqual(approvalResult(request,{decision:'decline',permissions:{network:{enabled:true}}}),{permissions:{},scope:'turn'});
  assert.deepEqual(approvalResult(request,{decision:'accept',scope:'session',permissions:{fileSystem:{write:['C:\\']}}}),{permissions,scope:'turn'});
});
test('tool questions require explicit nonempty answers for every question',()=>{
  const request={method:'item/tool/requestUserInput',params:{questions:[{id:'one'},{id:'two'}]}};
  assert.throws(()=>approvalResult(request,{answers:{one:'yes'}}));
  assert.deepEqual(approvalResult(request,{answers:{one:'yes',two:'no'}}),{answers:{one:{answers:['yes']},two:{answers:['no']}}});
});
test('image uploads are detected from bytes and cannot contain active SVG or HTML',()=>{
  assert.equal(imageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>bad()</script></svg>')),null);
  assert.equal(imageType(Buffer.from('<!doctype html><html>hello</html>')),null);
  assert.equal(imageType(Buffer.from([255,216,255,225,0,0,0,0,0,0,0,0])).mime,'image/jpeg');
  assert.equal(equal('secret','secret'),true);assert.equal(equal('secret','secret-long'),false);assert.equal(equal(undefined,'secret'),false);
});
