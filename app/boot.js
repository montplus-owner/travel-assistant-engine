// Classic script (CSP: script-src 'self'): loads the module app, shows a readable message if the browser is too old.
(function(){
  var v=document.getElementById('view');
  function fail(m){if(v)v.textContent=m;}
  window.addEventListener('error',function(e){if(e&&e.message&&/import|module|token|attribute|with/i.test(e.message))fail('Ta przegladarka jest za stara dla aplikacji (potrzebny aktualny Chrome). Plan w innym zrodle pozostaje bez zmian.');});
  var s=document.createElement('script');s.type='module';s.src='main.js';
  s.onerror=function(){fail('Nie udalo sie zaladowac aplikacji.');};
  document.body.appendChild(s);
})();
