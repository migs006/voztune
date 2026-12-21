/* Gerador de MP3 (lamejs, 156 KB): só é baixado na primeira exportação em MP3. */
declare const __LAME_URL__: string;

let loading: Promise<void> | null = null;

export function loadMp3(): Promise<void> {
  if (!loading) {
    loading = new Promise<void>((resolve, reject) => {
      const el = document.createElement('script');
      el.src = __LAME_URL__;
      el.onload = () => resolve();
      el.onerror = () => {
        el.remove();
        reject(new Error('o gerador de MP3 não foi baixado. Confira a internet e tente de novo, ou exporte em WAV.'));
      };
      document.head.appendChild(el);
    });
    loading.catch(() => { loading = null; });   // a próxima exportação tenta de novo
  }
  return loading;
}
