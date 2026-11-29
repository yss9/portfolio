// Canvas uploads from animated <img> elements use their first frame. Decode only
// the GIFs currently drawn by WebGL; native <picture> handles every fallback.
export function galleryFrames(onFrame) {
  const playing = new Map();
  const unsupported = new Set();
  const isAnimated = image => /\.gif(?:$|[?#])/i.test(image.currentSrc || image.src);

  function stop(url, state) {
    playing.delete(url);
    clearTimeout(state.timer);
    state.abort.abort();
    state.decoder?.close();
    state.frame?.close();
  }

  async function play(url, state) {
    try {
      const response = await fetch(url, {signal:state.abort.signal});
      if (!response.ok) throw Error('GIF unavailable');
      const bytes = await response.arrayBuffer();
      if (state.abort.signal.aborted) return;
      const decoder = state.decoder = new ImageDecoder({data:bytes,type:'image/gif'});
      await decoder.tracks.ready;
      let index = 0;
      async function advance() {
        try {
          const {image} = await decoder.decode({frameIndex:index});
          if (state.abort.signal.aborted) { image.close(); return; }
          state.frame?.close();
          state.frame = image;
          index = (index + 1) % decoder.tracks.selectedTrack.frameCount;
          onFrame();
          state.timer = setTimeout(advance, Math.max(20,(image.duration || 100000)/1000));
        } catch { failed(); }
      }
      await advance();
    } catch { failed(); }

    function failed() {
      if (state.abort.signal.aborted) return;
      unsupported.add(url);
      stop(url,state);
      onFrame();
    }
  }

  function sync(cards) {
    const urls = new Set(cards.filter(({image}) => isAnimated(image)).map(({image}) => image.currentSrc || image.src));
    for (const [url,state] of playing) if (!urls.has(url)) stop(url,state);
    if (!('ImageDecoder' in window)) return;
    for (const url of urls) {
      if (playing.has(url) || unsupported.has(url)) continue;
      const state = {abort:new AbortController()};
      playing.set(url,state);
      void play(url,state);
    }
  }
  return {sync, isAnimated, get:image => playing.get(image.currentSrc || image.src)?.frame};
}
