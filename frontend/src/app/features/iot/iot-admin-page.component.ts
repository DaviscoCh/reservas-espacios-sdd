import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Space, SpacesAdminApiService } from '../spaces/spaces-admin-api.service';
import {
  IotCommunication,
  IotDevice,
  IotOccupancy,
  IotApiService,
} from './iot-api.service';

@Component({
  selector: 'app-iot-admin-page',
  imports: [ReactiveFormsModule],
  templateUrl: './iot-admin-page.component.html',
  styleUrl: './iot-admin-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IotAdminPageComponent {
  private readonly formBuilder = inject(NonNullableFormBuilder);
  private readonly api = inject(IotApiService);
  private readonly spacesApi = inject(SpacesAdminApiService);

  protected readonly form = this.formBuilder.group({
    deviceCode: ['', [Validators.required]],
    spaceId: ['', [Validators.required]],
  });
  protected readonly devices = signal<IotDevice[]>([]);
  protected readonly spaces = signal<Space[]>([]);
  protected readonly associationSelections = signal<Record<string, string>>({});
  protected readonly credentialNotice = signal<{ deviceCode: string; credential: string } | null>(null);
  protected readonly confirmingRevocationId = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly listError = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);

  protected readonly communicationLabels: Record<IotCommunication, string> = {
    sin_dispositivo: 'Sin dispositivo asociado',
    sin_lectura: 'Sin lectura',
    conectado: 'Conectado',
    sin_comunicacion_reciente: 'Sin comunicación reciente',
    deshabilitado: 'Deshabilitado',
  };
  protected readonly occupancyLabels: Record<IotOccupancy, string> = {
    ocupado: 'Ocupado',
    desocupado: 'Desocupado',
    desconocido: 'Desconocido',
  };

  constructor() {
    this.loadDevices();
    this.loadSpaces();
  }

  protected submit(): void {
    this.formError.set(null);
    this.message.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const { deviceCode, spaceId } = this.form.getRawValue();
    const normalizedCode = deviceCode.trim();
    if (normalizedCode === '') {
      this.form.controls.deviceCode.setErrors({ required: true });
      this.form.controls.deviceCode.markAsTouched();
      return;
    }

    this.saving.set(true);
    this.api.registerDevice({ deviceCode: normalizedCode, spaceId }).subscribe({
      next: (registered) => {
        this.saving.set(false);
        this.credentialNotice.set({
          deviceCode: registered.deviceCode,
          credential: registered.credential,
        });
        this.message.set(`Dispositivo registrado: ${registered.deviceCode}.`);
        this.form.reset({ deviceCode: '', spaceId: '' });
        this.loadDevices();
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.formError.set(this.messageFor(error, 'No se pudo registrar el dispositivo.'));
      },
    });
  }

  protected hideCredential(): void {
    this.credentialNotice.set(null);
  }

  protected associationValue(device: IotDevice): string {
    return this.associationSelections()[device.id] ?? device.spaceId ?? '';
  }

  protected selectAssociation(deviceId: string, spaceId: string): void {
    this.associationSelections.update((current) => ({ ...current, [deviceId]: spaceId }));
  }

  protected saveAssociation(device: IotDevice): void {
    this.formError.set(null);
    this.message.set(null);
    const selected = this.associationSelections()[device.id] ?? device.spaceId ?? '';
    this.saving.set(true);
    this.api.updateAssociation(device.id, selected === '' ? null : selected).subscribe({
      next: (updated) => {
        this.saving.set(false);
        this.devices.update((current) => current.map((item) => (item.id === updated.id ? updated : item)));
        this.associationSelections.update((current) => {
          const next = { ...current };
          delete next[device.id];
          return next;
        });
        this.message.set(`Asociación actualizada para ${updated.deviceCode}.`);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.formError.set(this.messageFor(error, 'No se pudo actualizar la asociación.'));
      },
    });
  }

  protected rotate(device: IotDevice): void {
    this.formError.set(null);
    this.message.set(null);
    this.api.rotateCredential(device.id).subscribe({
      next: (rotated) => {
        this.credentialNotice.set({ deviceCode: device.deviceCode, credential: rotated.credential });
        this.message.set(`Credencial rotada para ${device.deviceCode}.`);
        this.loadDevices();
      },
      error: (error: unknown) => this.formError.set(this.messageFor(error, 'No se pudo rotar la credencial.')),
    });
  }

  protected askToRevoke(device: IotDevice): void {
    this.confirmingRevocationId.set(device.id);
  }

  protected cancelRevocation(): void {
    this.confirmingRevocationId.set(null);
  }

  protected revoke(device: IotDevice): void {
    this.formError.set(null);
    this.api.revokeCredential(device.id).subscribe({
      next: () => {
        this.confirmingRevocationId.set(null);
        if (this.credentialNotice()?.deviceCode === device.deviceCode) {
          this.credentialNotice.set(null);
        }
        this.message.set(`Credencial revocada para ${device.deviceCode}.`);
        this.loadDevices();
      },
      error: (error: unknown) => {
        this.confirmingRevocationId.set(null);
        this.formError.set(this.messageFor(error, 'No se pudo revocar la credencial.'));
      },
    });
  }

  private loadDevices(): void {
    this.api.listDevices().subscribe({
      next: (devices) => {
        this.devices.set(devices);
        this.listError.set(null);
      },
      error: (error: unknown) => this.listError.set(this.messageFor(error, 'No se pudieron cargar los dispositivos.')),
    });
  }

  private loadSpaces(): void {
    this.spacesApi.list().subscribe({
      next: (spaces) => {
        this.spaces.set(spaces.filter((space) => space.isActive));
      },
      error: (error: unknown) => this.listError.set(this.messageFor(error, 'No se pudieron cargar los espacios.')),
    });
  }

  private messageFor(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) return 'No se pudo conectar con el servidor.';
      const message = (error.error as { message?: unknown } | null)?.message;
      if (typeof message === 'string' && message.trim() !== '') return message;
    }
    return error instanceof Error && error.message !== '' ? error.message : fallback;
  }
}
