const path=require('node:path');
const runtime=path.join(__dirname,'runtime.json');
module.exports=require('node:fs').existsSync(runtime)?require(runtime).assets:path.resolve(__dirname,'../../../assets/webm');
