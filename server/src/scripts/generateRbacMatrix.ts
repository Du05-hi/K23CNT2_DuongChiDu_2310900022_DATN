import fs from 'fs';
import path from 'path';
import ts from 'typescript';

type RoutePolicy = {
  method: string;
  path: string;
  source: string;
  protected: boolean;
  roles: string[];
  scoped: string[];
};

const repoRoot = path.resolve(__dirname, '../../..');
const routesDir = path.resolve(__dirname, '../routes');
const outputPath = path.join(repoRoot, 'docs', 'ma-tran-phan-quyen.md');
const routeFiles = fs.readdirSync(routesDir).filter((file) => file.endsWith('Routes.ts'));
const indexPath = path.join(routesDir, 'index.ts');
const indexSource = fs.readFileSync(indexPath, 'utf8');
const indexFile = ts.createSourceFile(indexPath, indexSource, ts.ScriptTarget.Latest, true);
const imports = new Map<string, string>();
const mountPrefixes = new Map<string, string>();

for (const statement of indexFile.statements) {
  if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
    const binding = statement.importClause?.name;
    if (binding) imports.set(binding.text, statement.moduleSpecifier.text);
  }
}

function visitCalls(sourceFile: ts.SourceFile, callback: (node: ts.CallExpression) => void): void {
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) callback(node);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
}

visitCalls(indexFile, (call) => {
  if (
    ts.isPropertyAccessExpression(call.expression) &&
    call.expression.expression.getText(indexFile) === 'router' &&
    call.expression.name.text === 'use' &&
    ts.isStringLiteral(call.arguments[0]) &&
    ts.isIdentifier(call.arguments[1])
  ) {
    const imported = imports.get(call.arguments[1].text);
    if (imported) mountPrefixes.set(imported, call.arguments[0].text);
  }
});

const policies: RoutePolicy[] = [];

for (const file of routeFiles) {
  const fullPath = path.join(routesDir, file);
  const source = fs.readFileSync(fullPath, 'utf8');
  const sourceFile = ts.createSourceFile(fullPath, source, ts.ScriptTarget.Latest, true);
  const importPath = `./${file.replace(/\.ts$/, '')}`;
  const mountPrefix = mountPrefixes.get(importPath);
  if (!mountPrefix) continue;

  let routerProtected = false;
  const scopedGuards: Array<{ path: string; guard: string }> = [];
  visitCalls(sourceFile, (call) => {
    if (!ts.isPropertyAccessExpression(call.expression)) return;
    if (call.expression.expression.getText(sourceFile) !== 'router') return;
    if (call.expression.name.text !== 'use') return;

    const middlewareText = call.arguments.map((argument) => argument.getText(sourceFile)).join(' ');
    if (middlewareText.includes('authenticateToken')) routerProtected = true;
    if (
      ts.isStringLiteral(call.arguments[0]) &&
      /rejectPersonalProject|rejectForeignPersonalTask/.test(middlewareText)
    ) {
      scopedGuards.push({ path: call.arguments[0].text, guard: middlewareText });
    }
  });

  visitCalls(sourceFile, (call) => {
    if (!ts.isPropertyAccessExpression(call.expression)) return;
    if (call.expression.expression.getText(sourceFile) !== 'router') return;
    const method = call.expression.name.text.toUpperCase();
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'].includes(method)) return;
    const routePath = call.arguments[0];
    if (!routePath || !ts.isStringLiteral(routePath)) return;

    const handlerText = call.arguments.slice(1).map((argument) => argument.getText(sourceFile)).join(' ');
    const roleMatch = handlerText.match(/authorizeRoles\s*\(([^)]*)\)/);
    const roles = roleMatch
      ? Array.from(roleMatch[1].matchAll(/['"]([A-Z_]+)['"]/g), (match) => match[1])
      : [];
    const explicitlyAuthenticated = handlerText.includes('authenticateToken');
    const protectedRoute = routerProtected || explicitlyAuthenticated;
    const routeScoped = scopedGuards
      .filter(({ path: scopePath }) => routePath.text === scopePath || routePath.text.startsWith(`${scopePath}/`))
      .map(({ guard }) => guard.includes('rejectForeignPersonalTask') ? 'rejectForeignPersonalTask' : 'rejectPersonalProject');
    const usesProjectScope = /canManageProject|canAccessProject/.test(source);
    const guardLabels = [
      ...(protectedRoute ? ['authenticateToken'] : []),
      ...(roles.length ? [`authorizeRoles(${roles.join(', ')})`] : []),
      ...routeScoped,
      ...(usesProjectScope && /project|task/i.test(routePath.text) ? ['project/resource scope in controller'] : []),
    ];

    policies.push({
      method,
      path: `${mountPrefix}${routePath.text === '/' ? '' : routePath.text}`,
      source: file,
      protected: protectedRoute,
      roles,
      scoped: Array.from(new Set(guardLabels)),
    });
  });
}

function expectedForRole(policy: RoutePolicy, role: string, isForeignPersonalTask = false): string {
  if (!policy.protected) return 'Public handler';
  if (policy.roles.length && !policy.roles.includes(role)) return '403';
  if (role === 'EMPLOYEE' && isForeignPersonalTask) return '404';
  return policy.roles.length ? 'Role gate passes; handler decides' : 'Handler/resource scope decides';
}

function observed(expected: string): string {
  return expected === 'Public handler' ? 'NOT RUN (public)' : 'NOT RUN';
}

const lines = [
  '# Ma trận phân quyền API TaskFlow AI',
  '',
  `- Sinh tự động từ \`server/src/routes/*\` và mount trong \`server/src/routes/index.ts\`. Endpoint được tìm thấy: **${policies.length}**.`,
  '- Đây là kiểm kê chính sách từ middleware/route source. Các cột kết quả thực tế là **NOT RUN** cho tới khi từng request được thực thi; không được hiểu là Pass.',
  '- HTTP dự kiến: endpoint bảo vệ trả 401 khi thiếu token; vai trò bị chặn bởi `authorizeRoles` trả 403; quy tắc dữ liệu cá nhân có thể trả 404; route còn lại phụ thuộc controller và dữ liệu.',
  '',
  '| Method | Endpoint | Guard trong source | Không token (dự kiến / thực tế) | ADMIN (dự kiến / thực tế) | MANAGER cùng phòng (dự kiến / thực tế) | MANAGER khác phòng (dự kiến / thực tế) | EMPLOYEE được giao (dự kiến / thực tế) | EMPLOYEE không liên quan (dự kiến / thực tế) |',
  '|---|---|---|---|---|---|---|---|---|',
];

for (const policy of policies) {
  const noTokenExpected = policy.protected ? '401' : 'Public handler';
  const unrelatedPersonalTask = policy.scoped.includes('rejectForeignPersonalTask');
  const cells = [
    policy.method,
    `\`${policy.path}\``,
    policy.scoped.length
      ? policy.scoped.join(', ')
      : policy.protected ? 'authenticateToken' : 'public (no authentication middleware)',
    `${noTokenExpected} / ${observed(noTokenExpected)}`,
    `${expectedForRole(policy, 'ADMIN')} / ${observed(expectedForRole(policy, 'ADMIN'))}`,
    `${expectedForRole(policy, 'MANAGER')} / ${observed(expectedForRole(policy, 'MANAGER'))}`,
    `${expectedForRole(policy, 'MANAGER')} / ${observed(expectedForRole(policy, 'MANAGER'))}`,
    `${expectedForRole(policy, 'EMPLOYEE')} / ${observed(expectedForRole(policy, 'EMPLOYEE'))}`,
    `${expectedForRole(policy, 'EMPLOYEE', unrelatedPersonalTask)} / ${observed(expectedForRole(policy, 'EMPLOYEE', unrelatedPersonalTask))}`,
  ];
  lines.push(`| ${cells.join(' | ')} |`);
}

lines.push(
  '',
  '## Giới hạn và cách đọc',
  '',
  '- MANAGER cùng phòng/khác phòng được liệt kê riêng nhưng `authorizeRoles` không phân biệt phòng ban; quyền dự án được quyết định thêm ở handler qua `canManageProject`/`canAccessProject`.',
  '- EMPLOYEE được giao chỉ có nghĩa được phép qua role gate; quyền với task/dự án phụ thuộc assignee/member/creator. `rejectForeignPersonalTask` kiểm tra chủ tạo task cá nhân, không chỉ người được giao.',
  '- Bộ sinh này không gọi API và không truy cập DB. Trước khi xác nhận L3 cần chạy HTTP probe có token cho cả sáu trường hợp trên mọi endpoint, kiểm tra status/body và scope dữ liệu.',
  '- Route có nhiều controller aliases được giữ thành từng hàng riêng; middleware chung của router áp dụng cho toàn bộ endpoint thuộc router đó.',
  '',
  '## Kết luận L3',
  '',
  '**Làm dở — chưa có kết quả runtime.** Không ghi nhận Pass/Fail cho endpoint nào nếu chưa chạy probe thật.',
  '',
);

fs.writeFileSync(outputPath, lines.join('\n'), 'utf8');
console.log(`Đã sinh ${policies.length} endpoint vào ${path.relative(repoRoot, outputPath)}; runtime probes: 0.`);
