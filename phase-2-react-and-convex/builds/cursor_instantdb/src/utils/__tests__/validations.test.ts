import {
  validateProjectName,
  validateTaskTitle,
  validateTimeLogMinutes,
} from '../validations';

describe('Validations', () => {
  describe('validateProjectName', () => {
    it('should return error for empty name', () => {
      expect(validateProjectName('')).toBe('Project name is required');
      expect(validateProjectName('   ')).toBe('Project name is required');
    });

    it('should return error for name longer than 200 characters', () => {
      const longName = 'a'.repeat(201);
      expect(validateProjectName(longName)).toBe('Project name must be 200 characters or less');
    });

    it('should return null for valid name', () => {
      expect(validateProjectName('Valid Project')).toBeNull();
      expect(validateProjectName('a'.repeat(200))).toBeNull();
    });
  });

  describe('validateTaskTitle', () => {
    it('should return error for empty title', () => {
      expect(validateTaskTitle('')).toBe('Task title is required');
      expect(validateTaskTitle('   ')).toBe('Task title is required');
    });

    it('should return error for title longer than 200 characters', () => {
      const longTitle = 'a'.repeat(201);
      expect(validateTaskTitle(longTitle)).toBe('Task title must be 200 characters or less');
    });

    it('should return null for valid title', () => {
      expect(validateTaskTitle('Valid Task')).toBeNull();
      expect(validateTaskTitle('a'.repeat(200))).toBeNull();
    });
  });

  describe('validateTimeLogMinutes', () => {
    it('should return error for non-integer values', () => {
      expect(validateTimeLogMinutes(1.5)).toBe('Minutes must be a positive integer');
      expect(validateTimeLogMinutes(0)).toBe('Minutes must be a positive integer');
      expect(validateTimeLogMinutes(-1)).toBe('Minutes must be a positive integer');
    });

    it('should return null for valid minutes', () => {
      expect(validateTimeLogMinutes(1)).toBeNull();
      expect(validateTimeLogMinutes(60)).toBeNull();
      expect(validateTimeLogMinutes(120)).toBeNull();
    });
  });
});

