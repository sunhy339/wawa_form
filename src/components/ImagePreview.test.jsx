import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ImagePreview } from './UI';

describe('full-size image preview', () => {
  it('shows the selected image and lets users browse all results', () => {
    const onSelect = vi.fn();
    const results = [{ url: '/first.png' }, { url: '/second.png' }];
    const { container } = render(<ImagePreview results={results} index={0} onSelect={onSelect} />);
    expect(screen.getByAltText('生成结果 1').getAttribute('src')).toBe('/first.png');
    expect(container.querySelector('.image-preview-stage img').className).toBe('');
    expect(screen.getByText('1 / 2')).toBeTruthy();
    expect(screen.getByRole('button', { name: '上一张图片' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '下一张图片' }));
    expect(onSelect).toHaveBeenCalledWith(1);
  });

  it('disables next on the last result', () => {
    render(<ImagePreview results={[{ url: '/first.png' }, { url: '/second.png' }]} index={1} onSelect={vi.fn()} />);
    expect(screen.getByAltText('生成结果 2').getAttribute('src')).toBe('/second.png');
    expect(screen.getAllByRole('button', { name: '下一张图片' }).at(-1).disabled).toBe(true);
  });
});
