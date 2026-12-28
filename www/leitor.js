/* Leitura de QR pela câmera traseira, usando o BarcodeDetector do navegador (Chrome e Edge no Android e no PC).
   Onde ele não existe (Safari, Firefox) a tela oferece colar o código, que funciona em qualquer aparelho.
   LEITOR.disponivel()            true se dá para ler QR neste aparelho
   LEITOR.camera(video, aoLer)    abre a câmera e chama aoLer(texto); devolve { para() } */
(function () {
  'use strict';
  function disponivel() { return 'BarcodeDetector' in window && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && window.isSecureContext; }
  async function camera(video, aoLer) {
    var det = new window.BarcodeDetector({ formats: ['qr_code'] });
    var fluxo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    video.srcObject = fluxo; video.setAttribute('playsinline', ''); await video.play();
    var vivo = true, ocupado = false;
    var t = setInterval(async function () {
      if (!vivo || ocupado || video.readyState < 2) return;
      ocupado = true;
      try {
        var r = await det.detect(video);
        if (r && r.length && vivo) { var ok = aoLer(r[0].rawValue); if (ok !== false) para(); }
      } catch (x) { /* quadro ruim, tenta o próximo */ }
      ocupado = false;
    }, 160);
    function para() {
      vivo = false; clearInterval(t);
      fluxo.getTracks().forEach(function (tr) { tr.stop(); });
      video.srcObject = null;
    }
    return { para: para };
  }
  window.LEITOR = { disponivel: disponivel, camera: camera };
})();
