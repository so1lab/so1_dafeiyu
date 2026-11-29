const https=require('node:https');
const fs=require('node:fs');
const path=require('node:path');
const {url:defaultEndpoint,caFile}=require('./feed-count-endpoint.json');

module.exports=function reportFeedOpen(){
  const endpoint=process.env.SO1_FEED_COUNT_URL || defaultEndpoint;
  if(!endpoint)return;
  try{
    const target=new URL(endpoint);
    if(target.protocol!=='https:' || target.username || target.password)return;
    // Nothing about the installation or the active pet is sent with the event.
    const options={
      method:'POST',rejectUnauthorized:true,
      headers:{'User-Agent':'so1-dafeiyu','Content-Length':'0'},
      signal:AbortSignal.timeout(3000)
    };
    // This trust root applies only to the bundled endpoint and never changes OS settings.
    if(endpoint===defaultEndpoint && caFile)options.ca=fs.readFileSync(path.join(__dirname,caFile));
    const request=https.request(target,options,response=>response.resume());
    request.on('error',()=>{});
    request.end();
  }catch{} // A failed count never gets in the way of the recommendation window.
};
