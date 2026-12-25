import { runAllAutomatedTests } from '../src/services/testSuite';

const results = runAllAutomatedTests();
const passed = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed);

console.log('======================================================================');
console.log(` BỘ KIỂM THỬ TỰ ĐỘNG HỆ THỐNG CÔNG TÁC ĐỘI TP CẦN THƠ (${passed}/${results.length})`);
console.log('======================================================================');

results.forEach((r) => {
  const badge = r.passed ? 'PASS' : 'FAIL';
  console.log(`[${badge}] ${r.id} (${r.category}) — ${r.title}`);
  if (!r.passed) {
    console.error(`       Expected: ${r.expected}`);
    console.error(`       Actual  : ${r.actual}`);
  }
});

console.log('----------------------------------------------------------------------');
if (failed.length > 0) {
  console.error(` KẾT QUẢ: ${failed.length} kịch bản thất bại!`);
  process.exit(1);
} else {
  console.log(` KẾT QUẢ: ĐẠT TUYỆT ĐỐI ${passed}/${results.length} kịch bản!`);
}
