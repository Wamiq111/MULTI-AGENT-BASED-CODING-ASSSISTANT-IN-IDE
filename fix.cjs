const fs = require('fs');
const path = require('path');

const fixDir = (dir) => {
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const fullPath = path.join(dir, file);
    if (fs.statSync(fullPath).isDirectory()) {
      fixDir(fullPath);
    } else if (file.endsWith('.jsx') || file.endsWith('.js')) {
      let content = fs.readFileSync(fullPath, 'utf8');
      
      // Fix escaped backticks and template literals
      content = content.replace(/\\`/g, '`');
      content = content.replace(/\\\$/g, '$');
      
      // Add 'use client' if it's a jsx file
      if (file.endsWith('.jsx') && !content.includes("'use client'")) {
        content = "'use client';\n" + content;
      }
      
      fs.writeFileSync(fullPath, content);
    }
  }
};

fixDir('./src/components');
fixDir('./src/services');
fixDir('./src/app');
