import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [] }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('doll size template selection', () => {
  it('selects a template matching the chosen doll type', async () => {
    render(<App />);

    const typeSelect = screen.getByLabelText('娃娃类型');
    fireEvent.change(typeSelect, { target: { value: 'male' } });

    await waitFor(() => {
      expect(screen.getByLabelText('选择尺寸模板').value).toBe('男体模板 1');
    });
  });
});
