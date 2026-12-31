import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { routes } from '../../app.routes';
import { Space, SpacesAdminApiService } from '../spaces/spaces-admin-api.service';
import { IotDevice, IotApiService } from './iot-api.service';
import { IotAdminPageComponent } from './iot-admin-page.component';

function space(overrides: Partial<Space> = {}): Space {
  return {
    id: 'space-1',
    name: 'Sala Norte',
    type: 'sala',
    capacity: 20,
    location: 'Edificio A',
    isActive: true,
    ...overrides,
  };
}

function device(overrides: Partial<IotDevice> = {}): IotDevice {
  return {
    id: 'device-1',
    deviceCode: 'ESP32-SALA-01',
    spaceId: 'space-1',
    associationActive: true,
    isEnabled: true,
    lastOccupancy: 'desconocido',
    communication: 'sin_lectura',
    lastReportedAt: null,
    ...overrides,
  };
}

describe('IotAdminPageComponent', () => {
  let fixture: ComponentFixture<IotAdminPageComponent>;
  let element: HTMLElement;
  const listDevices = vi.fn();
  const registerDevice = vi.fn();
  const updateAssociation = vi.fn();
  const rotateCredential = vi.fn();
  const revokeCredential = vi.fn();
  const listSpaces = vi.fn();

  beforeEach(async () => {
    [listDevices, registerDevice, updateAssociation, rotateCredential, revokeCredential, listSpaces].forEach((fn) =>
      fn.mockReset(),
    );
    listDevices.mockReturnValue(of([device()]));
    listSpaces.mockReturnValue(of([space(), space({ id: 'space-2', name: 'Sala Sur' })]));

    await TestBed.configureTestingModule({
      imports: [IotAdminPageComponent],
      providers: [
        {
          provide: IotApiService,
          useValue: { listDevices, registerDevice, updateAssociation, rotateCredential, revokeCredential },
        },
        { provide: SpacesAdminApiService, useValue: { list: listSpaces } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(IotAdminPageComponent);
    element = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  async function setValue(selector: string, value: string): Promise<void> {
    const control = element.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
    control.value = value;
    control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input'));
    await fixture.whenStable();
  }

  async function click(selector: string, text?: string): Promise<void> {
    const buttons = Array.from(element.querySelectorAll<HTMLButtonElement>(selector));
    const target = text ? buttons.find((button) => button.textContent?.trim() === text) : buttons[0];
    target!.click();
    await fixture.whenStable();
  }

  it('carga espacios y dispositivos sin mostrar ni persistir credenciales', () => {
    expect(listDevices).toHaveBeenCalledTimes(1);
    expect(listSpaces).toHaveBeenCalledTimes(1);
    expect(element.textContent).toContain('ESP32-SALA-01');
    expect(element.textContent).not.toContain('credentialHash');
    expect(element.querySelector('.credential-output')).toBeNull();
  });

  it('registra la pantalla en una ruta protegida para administradores', async () => {
    const route = routes.find((candidate) => candidate.path === 'admin/iot');

    expect(route?.canActivate).toHaveLength(1);
    await expect(route?.loadComponent?.()).resolves.toBe(IotAdminPageComponent);
  });

  it('registra un dispositivo y presenta la credencial solo en la vista actual', async () => {
    const credential = 'secreto-de-un-solo-uso';
    registerDevice.mockReturnValue(of({ ...device({ id: 'device-2' }), credential }));
    await setValue('#device-code', 'ESP32-SALA-02');
    await setValue('#space-id', 'space-2');
    await click('button[type="submit"]');

    expect(registerDevice).toHaveBeenCalledWith({ deviceCode: 'ESP32-SALA-02', spaceId: 'space-2' });
    expect(element.querySelector('.credential-output')?.textContent).toContain(credential);
    expect(JSON.stringify(listDevices.mock.results)).not.toContain(credential);

    await click('button', 'Ocultar credencial');
    expect(element.querySelector('.credential-output')).toBeNull();
    expect(element.textContent).not.toContain(credential);
  });

  it('permite cambiar la asociación y muestra errores de servidor', async () => {
    updateAssociation.mockReturnValue(of(device({ spaceId: 'space-2' })));
    const associationSelect = element.querySelector<HTMLSelectElement>('#association-device-1')!;
    associationSelect.value = 'space-2';
    associationSelect.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    await click('.device button', 'Guardar asociación');

    expect(updateAssociation).toHaveBeenCalledWith('device-1', 'space-2');

    updateAssociation.mockReturnValue(
      throwError(() => new Error('No se pudo asociar el dispositivo')),
    );
    associationSelect.value = 'space-1';
    associationSelect.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    await click('.device button', 'Guardar asociación');
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('No se pudo asociar el dispositivo');
  });

  it('rota y revoca credenciales mediante acciones explícitas', async () => {
    rotateCredential.mockReturnValue(of({ deviceId: 'device-1', credential: 'credencial-nueva' }));
    revokeCredential.mockReturnValue(of(undefined));

    await click('.device button', 'Rotar credencial');
    expect(rotateCredential).toHaveBeenCalledWith('device-1');
    expect(element.querySelector('.credential-output')?.textContent).toContain('credencial-nueva');

    await click('.device button', 'Revocar credencial');
    await click('.device button', 'Confirmar revocación');
    expect(revokeCredential).toHaveBeenCalledWith('device-1');
    expect(element.textContent).toContain('Credencial revocada');
  });
});
