#!/usr/bin/env node
'use strict';

const { main } = require('../lib/installer');
main(process.argv.slice(2)).catch(error => {
  console.error(`HyperBDR: ${error.message}`);
  process.exitCode = 1;
});
