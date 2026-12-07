import { searchSteps, type Inputs } from './core';
self.onmessage=async(event:MessageEvent<Inputs>)=>{try {
  const steps=searchSteps(event.data); let step=steps.next();
  while(!step.done){
    self.postMessage({type:'progress',...step.value});
    // Process bounded batches and yield between them for worker responsiveness.
    await new Promise<void>(resolve=>setTimeout(resolve,0));
    step=steps.next();
  }
  self.postMessage({type:'complete',result:step.value});
}catch(error){self.postMessage({type:'error',message:error instanceof Error?error.message:'Calculation failed.'});}};
