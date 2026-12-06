import { describe, expect, it } from 'vitest';
import { isPersonalProject, PERSONAL_PROJECT_NAME } from '../src/utils/personalProject';

describe('isPersonalProject', () => {
  it('nhận diện chính xác dự án lưu việc cá nhân', () => {
    expect(isPersonalProject({ name: PERSONAL_PROJECT_NAME })).toBe(true);
    expect(isPersonalProject({ name: 'Công việc cá nhân khác' })).toBe(false);
    expect(isPersonalProject(null)).toBe(false);
    expect(isPersonalProject(undefined)).toBe(false);
  });
});
