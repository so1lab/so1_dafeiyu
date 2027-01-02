'use strict';

// 在桌宠窗口运行。检查和换动作放在同一次调用里，避免检查完又进入睡眠。
// 宿主每次按下宠物都会重建 dragState，可识别两次检查之间已经完成的拖拽。
function rendererStep(op, key, clip, expires, expectedGen, portable) {
  if (typeof sprites === 'undefined' || !sprites[0] || Date.now() > expires) return false;
  const s = sprites[0];
  if (s.frozen || s.dragState?.active || typeof s.sleeping !== 'boolean') return false;
  if (op === 'inspect') {
    if (!s.fishFeed || s.fishFeed.pointer !== s.dragState) s.fishFeed = {pointer:s.dragState, key};
    s.fishFeedPreview = null;
    return {key:s.fishFeed.key, sleeping:s.sleeping, waking:s.sleepPhase === 'end'};
  }
  if (op === 'ready' || op === 'leave') {
    if (s.sleeping || !clip) return false;
    if (op === 'leave' && (!s.fishFeedPreview || s.fishFeedPreview.gen !== s.gen ||
        s.fishFeedPreview.pointer !== s.dragState)) return false;
    s.stopMove();
    s.stopThrow();
    s.switchTo(clip, op === 'leave');
    s.fishFeedPreview = op === 'ready' ? {gen:s.gen, pointer:s.dragState} : null;
    return true;
  }
  if (!s.fishFeed || s.fishFeed.key !== key || s.fishFeed.pointer !== s.dragState) return false;
  if (op === 'state') return s.sleeping ? 'sleeping' : 'awake';
  if (s.sleeping) return false;
  if (op === 'deliver') return expectedGen === s.gen && s.anim === clip;
  if (op !== 'bite' || !clip) return false;
  // switchTo 有可能同步换前台，先记下即将播放的元素。保留上游 onended，
  // 由 task-guard 在送件期间拦住随机待机，睡眠的原生收尾仍正常运行。
  const video = s.front === 0 ? s.videoB : s.videoA;
  if (!video) return false;
  s.stopMove();
  s.stopThrow();
  s.switchTo(clip, true);
  const gen = s.gen;
  return new Promise(resolve => {
    const valid = () => s.gen === gen && s.anim === clip && !s.sleeping && !s.frozen &&
      !s.dragState?.active && s.fishFeed?.key === key && s.fishFeed.pointer === s.dragState;
    const finish = ok => {
      clearInterval(watch);
      video.removeEventListener('ended', ended);
      video.removeEventListener('error', failed);
      resolve(ok);
    };
    const ended = () => finish(valid() ? {gen} : false);
    const failed = () => finish(false);
    const watch = setInterval(() => {
      if (Date.now() >= expires || !valid()) finish(false);
      else if(portable && !s.pending && video.currentTime>=.85)ended();
    }, 100);
    video.addEventListener('ended', ended);
    video.addEventListener('error', failed);
  });
}

async function bounded(work, ms) {
  let timer;
  try {
    return await Promise.race([work(), new Promise(resolve => {
      timer = setTimeout(() => resolve(false), ms);
    })]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = function feedPoses({pets, host, actionsFor, wakeMs=30000, requestMs=3500,
                                   pollMs=80, renderMs=1500, biteMs=12000}) {
  const waking = new WeakMap();
  let serial = 0;
  const available = pet => pet && !pet.isDestroyed() && pet.isVisible();
  function step(pet, op, key, clip, timeout=renderMs, gen, portable=false) {
    return bounded(() => {
      if (!available(pet)) return false;
      const args = [op, key, clip, Date.now()+timeout, gen, portable];
      return pet.webContents.executeJavaScript('('+rendererStep.toString()+')(...'+JSON.stringify(args)+')');
    }, timeout);
  }

  // 同一只宠物的连续投喂共享一次唤醒。HTTP 成功只说明宿主接收了请求，
  // 必须等原版起床动画的 handleEnded 真正清掉 sleeping 才能切到吞件。
  async function wakeIfSleeping(pet, state) {
    if (!state.sleeping) return true;
    if (waking.has(pet)) return waking.get(pet);
    const wake = (async () => {
      const id = [...pets.entries()].find(([, p]) => p === pet)?.[0];
      if (typeof id !== 'string' || !id) return false;
      if (!state.waking) {
        const query = '?pet=' + encodeURIComponent(id);
        const reply = await bounded(() => host('POST', '/dsh-pet-7340/wake' + query, '{}'), requestMs);
        if (reply?.status !== 200) return false;
        const body = JSON.parse(reply.body);
        if (body?.ok !== true || body.sleeping !== false) return false;
      }
      const deadline = Date.now() + wakeMs;
      while (available(pet) && pets.get(id) === pet && Date.now() < deadline) {
        const phase = await step(pet, 'state', state.key);
        if (phase === 'awake') return true;
        if (phase !== 'sleeping') return false;
        await new Promise(resolve => setTimeout(resolve, pollMs));
      }
      return false;
    })().catch(() => false);
    waking.set(pet, wake);
    try { return await wake; } finally { waking.delete(pet); }
  }

  function preview(pet, stage) {
    if (stage !== 'ready' && stage !== 'leave') return false;
    return step(pet, stage, null, actionsFor(pet)[stage === 'ready' ? 'ready' : 'idle']?.clip);
  }

  // 只有通过来源、权限与路径校验的实际投放才进入这里。唤醒和文件分类可并行，
  // 吞件与送件则由 main 的演出队列按批次串行执行。
  function begin(pet) {
    const bite = actionsFor(pet).bite;
    const clip = bite?.clip;
    const ready = step(pet, 'inspect', ++serial).then(async state => {
      if (!state || !await wakeIfSleeping(pet, state)) return null;
      return state.key;
    }).catch(() => null);
    let played;
    return {
      async bite() {
        const key = await ready;
        if (key == null) return false;
        played = await step(pet, 'bite', key, clip, biteMs, null, !!bite?.portable);
        return !!played;
      },
      async canDeliver() {
        return !!played && step(pet, 'deliver', await ready, clip, renderMs, played.gen);
      }
    };
  }
  return {preview, begin};
};
