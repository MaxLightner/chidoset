export const watchMarkup='<span class="watch-spinner" aria-hidden="true"></span><strong data-watch-title>محیط سه‌بعدی در حال آماده‌شدن است</strong><p data-watch-message>در حال دریافت صحنه اپلیکیشن…</p><progress data-watch-progress aria-label="مدل‌های بارگذاری‌شده" hidden></progress><button type="button" data-watch-retry hidden>تلاش دوباره</button>';
export function renderWatchState(root,state){
 root.hidden=['connected','stale','loading','model-error'].includes(state.phase);root.dataset.phase=state.phase;
 root.setAttribute('aria-busy',String(['loading','camera','scanning','approval'].includes(state.phase)));
 root.querySelector('[data-watch-title]').textContent=state.label;
 root.querySelector('[data-watch-message]').textContent=state.message;
 const progress=root.querySelector('[data-watch-progress]');progress.hidden=state.total===undefined;progress.max=Math.max(1,state.total||0);progress.value=state.total===0?1:state.loaded||0;
 root.querySelector('[data-watch-retry]').hidden=!['error','model-error','camera','ended'].includes(state.phase);
}
