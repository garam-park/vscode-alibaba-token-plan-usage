'use strict';

const { fetchUsage } = require('./index');
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  input += chunk;
  if (input.length > 1000000) process.exit(1);
});
process.stdin.on('end', async () => {
  try {
    const { cookie, baseUrl } = JSON.parse(input);
    input = '';
    const result = await fetchUsage(cookie, baseUrl, undefined, 15000, {
      onProgress: message => process.stderr.write(`${message}\n`)
    });
    process.stdout.write(JSON.stringify({ result }));
  } catch (error) {
    process.stdout.write(JSON.stringify({ error: error.message }));
    process.exitCode = 1;
  }
});
