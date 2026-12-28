const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {allowedNavigation,secureWebPreferences}=require('./security.cjs');
const home=path.resolve('fixture/index.html');
test('desktop allows its local entry point and ordinary secure checkout pages',()=>{
 assert.equal(allowedNavigation(pathToFileURL(home).href+'#/trips',home),true);
 assert.equal(allowedNavigation('https://checkout.cashfree.com/fixture',home),true);
 assert.equal(allowedNavigation('about:blank',home),true);
 assert.equal(allowedNavigation('blob:https://pickandsync.com/synthetic',home),true);
});
test('desktop rejects arbitrary local files, active URLs and insecure protocols',()=>{
 for(const url of [pathToFileURL(path.resolve('fixture/private.txt')).href,'javascript:alert(1)','data:text/html,fixture','http://example.com','https://name:password@example.com','custom://fixture'])
  assert.equal(allowedNavigation(url,home),false);
 assert.equal(secureWebPreferences.sandbox,true);assert.equal(secureWebPreferences.nodeIntegration,false);assert.equal(secureWebPreferences.webviewTag,false);
});
