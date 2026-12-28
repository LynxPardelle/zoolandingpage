import { TestBed } from '@angular/core/testing';
import { ConfigStoreService } from '@/app/shared/services/config-store.service';
import { environment } from '@/environments/environment';
import type { TQaTarget } from '@/app/shared/types/environment.type';
import { QaPointerComponent } from './qa-pointer.component';

describe('QA pointer shield', () => {
  function mount() {
    const preview = environment.qaPreview;
    if (preview?.mode !== 'local') throw new Error('Tests require the offline catalog.');
    const targets: TQaTarget[] = [
      { type: 'interaction-scope', id: 'filters', label: 'Filtros' },
      { type: 'button', id: 'apply', label: 'Buscar' },
    ];
    const form = document.createElement('form');
    const submit = document.createElement('button');
    form.append(submit);
    spyOn(form, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 0, 320, 190));
    spyOn(submit, 'getBoundingClientRect').and.returnValue(new DOMRect(20, 30, 100, 40));
    const hit = spyOn(document, 'elementsFromPoint').and.returnValue([submit, form]);
    const click = jasmine.createSpy('click');
    submit.addEventListener('click', click);
    TestBed.configureTestingModule({
      imports: [QaPointerComponent],
      providers: [{ provide: ConfigStoreService, useValue: { siteConfig: () => null, pageConfig: () => null } }],
    });
    const fixture = TestBed.createComponent(QaPointerComponent);
    fixture.componentRef.setInput('context', { preview, page: { ...preview.pages[0], targets } });
    fixture.componentRef.setInput('lookup', (target: TQaTarget) => target.id === 'apply' ? submit : form);
    fixture.detectChanges();
    const shield = fixture.nativeElement.querySelector('.shield') as HTMLElement;
    const coords = { clientX: 70, clientY: 50, bubbles: true, cancelable: true };
    const down = () => shield.dispatchEvent(new PointerEvent('pointerdown', { ...coords, isPrimary: true }));
    const pick = (clientX = 70) => shield.dispatchEvent(new MouseEvent('click', { ...coords, clientX }));
    return { fixture, hit, down, pick, shield, click, pointer: fixture.componentInstance };
  }

  it('chooses the inner approved control without dispatching any event to the form', () => {
    const { down, pick, click, pointer } = mount();
    down();
    expect(pick()).toBeFalse();
    expect(click).not.toHaveBeenCalled();
    expect(pointer.pin()).toEqual({ target: 'apply', x: 5000, y: 5000, width: 100, height: 40 });
    expect(pointer.href()).toBe(''); // No handoff for a stale site.
  });

  it('sends unknown DOM nodes to the page and drops their ID and text', () => {
    const { down, pick, hit, pointer } = mount();
    const unknown = document.createElement('a');
    unknown.id = 'unregistered';
    unknown.textContent = 'synthetic label';
    hit.and.returnValue([unknown]);
    down();
    pick();
    expect(pointer.pin()?.target).toBe('page');
    expect(JSON.stringify(pointer.pin())).not.toMatch(/unregistered|synthetic/);
  });

  it('covers late content in a fixed-height body and blocks activation before repaint', async () => {
    const { fixture } = mount();
    const host = fixture.nativeElement as HTMLElement;
    const height = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight) + 700;
    const card = document.createElement('button');
    document.body.append(card);
    try {
      spyOnProperty(document.body, 'scrollHeight', 'get').and.returnValue(height);
      card.dispatchEvent(new Event('load'));
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      expect(host.style.height).toBe(height + 'px');
      const click = () => card.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      expect(click()).toBeFalse();
      fixture.destroy();
      expect(click()).toBeTrue();
    } finally {
      card.remove();
    }
  });

  it('ignores drags, cancelled gestures and clicks without a corresponding pointer', () => {
    const { down, pick, shield, pointer } = mount();
    pick();
    down();
    pick(140);
    down();
    shield.dispatchEvent(new PointerEvent('pointercancel'));
    pick();
    expect(pointer.pin()).toBeUndefined();
  });
});
