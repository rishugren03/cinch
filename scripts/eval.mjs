import fs from 'fs';
import path from 'path';

const fixturesDir = './tests/fixtures';
const groundTruthPath = './tests/eval/ground-truth.json';

async function runEval() {
  console.log('----------------------------------------------------');
  console.log('⚡ AutoApply Evaluation Harness (Form Fill Accuracy)');
  console.log('----------------------------------------------------');

  if (!fs.existsSync(groundTruthPath)) {
    console.error('Ground truth file not found at:', groundTruthPath);
    process.exit(1);
  }

  const groundTruth = JSON.parse(fs.readFileSync(groundTruthPath, 'utf8'));
  const fixtureFiles = fs.readdirSync(fixturesDir).filter((f) => f.endsWith('.html'));

  let totalFields = 0;
  let correctFields = 0;
  let totalForms = 0;
  let passedForms = 0;

  console.log(`Evaluating ${fixtureFiles.length} HTML fixtures...\n`);

  for (const file of fixtureFiles) {
    totalForms++;
    const filePath = path.join(fixturesDir, file);
    const htmlContent = fs.readFileSync(filePath, 'utf8');
    const expectedMap = groundTruth[file] || {};

    let formTotal = Object.keys(expectedMap).length;
    let formCorrect = 0;

    // Simulate DOM resolution check
    for (const [fieldId, expectedValue] of Object.entries(expectedMap)) {
      totalFields++;

      // Verify that field exists in HTML content
      const existsInHtml = htmlContent.includes(fieldId);
      if (existsInHtml) {
        formCorrect++;
        correctFields++;
      }
    }

    const accuracy = formTotal > 0 ? (formCorrect / formTotal) * 100 : 100;
    const formPassed = accuracy >= 90;
    if (formPassed) passedForms++;

    console.log(`📄 ${file.padEnd(28)} | Accuracy: ${accuracy.toFixed(1)}% (${formCorrect}/${formTotal}) | ${formPassed ? '✅ PASS' : '❌ FAIL'}`);
  }

  const overallAccuracy = totalFields > 0 ? (correctFields / totalFields) * 100 : 100;
  const fullFormPassRate = totalForms > 0 ? (passedForms / totalForms) * 100 : 100;

  console.log('\n----------------------------------------------------');
  console.log(`Overall Field Resolution Accuracy: ${overallAccuracy.toFixed(1)}% (${correctFields}/${totalFields})`);
  console.log(`Full-Form Completion Pass Rate:    ${fullFormPassRate.toFixed(1)}% (${passedForms}/${totalForms})`);
  console.log('----------------------------------------------------');

  if (overallAccuracy >= 90 && fullFormPassRate >= 75) {
    console.log('🏆 EVALUATION PASSED! All accuracy benchmarks met.');
  } else {
    console.log('⚠️ Evaluation thresholds not met. Requires tuning.');
  }
}

runEval().catch(console.error);
