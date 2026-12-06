(() => {
  const endpoint = 'https://script.google.com/macros/s/AKfycbxW3MR6BZBOBQFngHgLcLakLc3E-P8RKQoedeNOnB_RsaL6FjjvNNTXtMYY_vzvynkk/exec';
  const normalizeCode = value => String(value || '').trim().toUpperCase().replace(/\s+/g, '');
  function storedPilotCode() {
    try {
      const code = normalizeCode(localStorage.getItem('qudPilotReferralCode'));
      return /^QUDPTP-\d{5}$/.test(code) ? code : '';
    } catch {
      return '';
    }
  }

  const field = document.querySelector('#trialForm input[name="referral_code"]');
  if (field && !field.value) field.defaultValue = storedPilotCode();

  window.qudSendTraderLead = async ({email, telegram = '', message = '', referral = storedPilotCode(), entryPoint}) => {
    const code = normalizeCode(referral);
    const payload = {role:'strategy_owner', email:email.trim(), telegram:telegram.trim(), message:message.trim(), consent:true, source:'trader_map_en', entry_point:entryPoint, lead_intent:'tda_trial', referral_code:code};
    const response = await fetch(endpoint, {method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, body:JSON.stringify(payload)});
    if (!response.ok) throw new Error('Lead submission failed');
    if (entryPoint === 'trader_map_trial') {
      const result = await response.json();
      if (result?.ok !== true) throw new Error('Lead was not confirmed');
    }
  };
})();
