/** v75: share the score of the run that just ended (phone share sheet, otherwise copy to the clipboard). */
const btn = document.getElementById('shareBtn');
if (btn) btn.innerHTML = `<i style="width:24px;height:24px;margin-right:6px;filter:drop-shadow(0 2px 0 #0007);flex:none;background:url('ui/op/T_OPI_Friends.webp') center/contain no-repeat"></i>SHARE`;
btn?.addEventListener('click', async () => {
  const score = document.getElementById('overScore')?.textContent?.trim() || '0';
  const url = location.origin + location.pathname;
  const text = `I scored ${score} in TRACKOO! Can you beat it? ${url}`;
  try {
    if (navigator.share) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      const was = btn.innerHTML;
      btn.textContent = 'COPIED';
      setTimeout(() => (btn.innerHTML = was), 1500);
    }
  } catch {
    /* share sheet closed */
  }
});
