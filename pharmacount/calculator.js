'use strict';

const inventoryCalculator = (() => {
  const symbols = {'+':'+', '-':'−', '*':'×', '/':'÷'};
  const limit = BigInt(Number.MAX_SAFE_INTEGER);
  const complete = t => Array.isArray(t) || /\d$/.test(t);

  // Keep fractions exact, even when a repeating decimal is shown on screen.
  function decimal(text) {
    const places = (text.split('.')[1] || '').length;
    return [BigInt(text.replace('.', '')), 10n ** BigInt(places)];
  }
  function calculate(tokens) {
    if (!tokens[0] || tokens[0] === '-') return [0n,1n];
    let [n,d] = Array.isArray(tokens[0]) ? tokens[0] : decimal(tokens[0]);
    let sum = 0n, base = 1n;
    // Complete each product or quotient before adding it to the running sum.
    for (let i = 1; i < tokens.length && tokens[i+1]; i += 2) {
      const [a,b] = decimal(tokens[i+1]);
      switch (tokens[i]) {
        case '*': n *= a; d *= b; break;
        case '/': n *= b; d *= a; break;
        default:
          sum = sum*d + n*base;
          base *= d;
          n = tokens[i] === '-' ? -a : a;
          d = b;
      }
    }
    return [sum*d + n*base, base*d];
  }
  // Fold the whole expression into a single exact operand, never its rounded display.
  function reduce([n,d]) {
    let a = n < 0n ? -n : n, b = d;
    while (b) [a,b] = [b,a%b];
    return [n/a,d/a];
  }
  function format([n,d]) {
    const sign = n < 0n ? '−' : '';
    if (n < 0n) n = -n;
    let result = sign + (n/d);
    n %= d;
    if (n) result += ',';
    for (let i = 0; n && i < 12; i++) {
      n *= 10n;
      result += n/d;
      n %= d;
    }
    return n ? result + '…' : result;
  }
  function create() {
    let tokens = [''], tooLong = false;
    function read() {
      const expression = tokens.map((t,i) => i%2 ? symbols[t] : Array.isArray(t) ?
        format(t) : t.replace('-', '−').replace('.', ',')).join(' ').trim();
      const [n,d] = calculate(tokens);
      const last = tokens[tokens.length-1];
      const error = tooLong ? 'Phép tính quá dài.' :
        !d ? 'Không thể chia cho 0.' :
        n > limit*d || n < -limit*d ? 'Kết quả vượt giới hạn số đếm.' : '';
      return {expression, result:error ? '—' : format([n,d]),
        value:!error && complete(last) && n%d === 0n ? Number(n/d) : null, error};
    }
    function press(key) {
      const i = tokens.length-1, last = tokens[i];
      if (key === 'AC') {
        tokens = [''];
      } else if (key === 'Backspace') {
        if (i && !last) tokens.splice(-2);
        else tokens[i] = Array.isArray(last) ? '' : last.slice(0,-1);
      } else if (tooLong || typeof key !== 'string') {
        return read();
      } else if (key === '=') {
        if (complete(last) && !read().error) tokens = [reduce(calculate(tokens))];
      } else if (key === '.') {
        if (Array.isArray(last)) tokens[i] = '0.';
        else if (!last.includes('.')) tokens[i] += complete(last) ? '.' : '0.';
      } else if (/^\d$/.test(key)) {
        tokens[i] = Array.isArray(last) ? key : last.replace(/^(-?)0$/, '$1') + key;
      } else if (/^[+*/-]$/.test(key)) {
        if (!i && !last && key === '-') tokens[0] = '-';
        else if (i && !last) tokens[i-1] = key;
        else if (last && last !== '-') tokens.push(key,'');
      }
      // Bound both user input and denominator growth across repeated divisions.
      tooLong = tokens.reduce((len,t) => len + (Array.isArray(t) ? String(t[1]).length : t.length), 0) > 256;
      return read();
    }
    return {press,read};
  }
  return {create};
})();
if (typeof module !== 'undefined') module.exports = inventoryCalculator;
