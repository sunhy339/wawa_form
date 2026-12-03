import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImagePreview, Modal } from './UI';

afterEach(() => {
  cleanup();
});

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
    render(
      <ImagePreview
        results={[{ url: '/first.png' }, { url: '/second.png' }]}
        index={1}
        onSelect={vi.fn()}
      />
    );
    expect(screen.getByAltText('生成结果 2').getAttribute('src')).toBe('/second.png');
    expect(screen.getAllByRole('button', { name: '下一张图片' }).at(-1).disabled).toBe(true);
  });

  it('navigates with ArrowLeft and ArrowRight keys and cleans up listeners', () => {
    const onSelect = vi.fn();
    const results = [{ url: '/first.png' }, { url: '/second.png' }, { url: '/third.png' }];
    const { unmount } = render(<ImagePreview results={results} index={1} onSelect={onSelect} />);

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenCalledWith(2);

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(onSelect).toHaveBeenCalledWith(0);

    onSelect.mockClear();
    unmount();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('closes Modal on Escape key and removes listener on unmount', () => {
    const onClose = vi.fn();
    const { unmount } = render(
      <Modal title="测试弹窗" onClose={onClose}>
        <div>内容</div>
      </Modal>
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    onClose.mockClear();
    unmount();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('toggles split-screen compare view with slider when compareUrl is provided', () => {
    const { container } = render(
      <ImagePreview
        results={[{ url: '/generated.png' }]}
        index={0}
        onSelect={vi.fn()}
        compareUrl="/doll-ref.png"
        compareLabel="原娃参考"
      />
    );

    const toggleBtn = screen.getByRole('button', { name: '对比原娃' });
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByLabelText('对比滑块')).toBeNull();

    fireEvent.click(toggleBtn);
    const slider = screen.getByLabelText('对比滑块');
    expect(slider.value).toBe('50');
    expect(screen.getByAltText('原娃参考').getAttribute('src')).toBe('/doll-ref.png');
    expect(screen.getByAltText('生成结果 1').getAttribute('src')).toBe('/generated.png');

    fireEvent.change(slider, { target: { value: '70' } });
    expect(slider.value).toBe('70');
    expect(container.querySelector('.image-compare-before-layer').style.clipPath).toBe(
      'inset(0 30% 0 0)'
    );

    fireEvent.click(screen.getByRole('button', { name: '退出对比' }));
    expect(screen.queryByLabelText('对比滑块')).toBeNull();
    expect(screen.getByAltText('生成结果 1').getAttribute('src')).toBe('/generated.png');
  });
});
