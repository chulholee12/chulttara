import { execFileSync } from "node:child_process";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

function checkRepository() {
  if (git("branch", "--show-current") !== "main") {
    console.error("운영 배포는 main 브랜치에서 실행하세요.");
    process.exit(1);
  }
  if (git("status", "--porcelain", "--untracked-files=normal")) {
    console.error(
      "커밋되지 않은 변경 사항이 있습니다. 파일을 검토하고 커밋한 뒤 다시 실행하세요.",
    );
    process.exit(1);
  }
}

checkRepository();
const commit = git("rev-parse", "HEAD");
for (const task of ["build", "test"]) {
  execFileSync(process.execPath, [process.env.npm_execpath, "run", task], {
    stdio: "inherit",
  });
}
checkRepository();
if (git("rev-parse", "HEAD") !== commit) {
  console.error("검증 중 커밋이 변경됐습니다. 다시 실행하세요.");
  process.exit(1);
}
execFileSync("git", ["push", "origin", commit + ":refs/heads/main"], {
  stdio: "inherit",
});
console.log("새 커밋이 올라가면 Cloudflare 자동 배포가 시작됩니다.");
console.log(
  "빌드 확인 https://github.com/chulholee12/chulttara/commit/" +
    commit +
    "/checks",
);
