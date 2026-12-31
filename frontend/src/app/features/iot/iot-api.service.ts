import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export type IotOccupancy = 'ocupado' | 'desocupado' | 'desconocido';
export type IotCommunication =
  | 'sin_dispositivo'
  | 'sin_lectura'
  | 'conectado'
  | 'sin_comunicacion_reciente'
  | 'deshabilitado';

export interface IotDevice {
  id: string;
  deviceCode: string;
  spaceId: string | null;
  associationActive: boolean;
  isEnabled: boolean;
  lastOccupancy: IotOccupancy;
  lastReportedAt: string | null;
  communication: IotCommunication;
}

export interface RegisterIotDeviceInput {
  deviceCode: string;
  spaceId: string;
}

export interface RegisteredIotDevice extends IotDevice {
  credential: string;
}

export interface RotatedIotCredential {
  deviceId: string;
  credential: string;
}

@Injectable({ providedIn: 'root' })
export class IotApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiBaseUrl}/iot`;

  listDevices(): Observable<IotDevice[]> {
    return this.http.get<IotDevice[]>(`${this.baseUrl}/devices`);
  }

  registerDevice(input: RegisterIotDeviceInput): Observable<RegisteredIotDevice> {
    return this.http.post<RegisteredIotDevice>(`${this.baseUrl}/devices`, input);
  }

  updateAssociation(deviceId: string, spaceId: string | null): Observable<IotDevice> {
    return this.http.patch<IotDevice>(
      `${this.baseUrl}/devices/${encodeURIComponent(deviceId)}/association`,
      { spaceId },
    );
  }

  rotateCredential(deviceId: string): Observable<RotatedIotCredential> {
    return this.http.post<RotatedIotCredential>(
      `${this.baseUrl}/devices/${encodeURIComponent(deviceId)}/credential/rotate`,
      {},
    );
  }

  revokeCredential(deviceId: string): Observable<void> {
    return this.http.delete<void>(
      `${this.baseUrl}/devices/${encodeURIComponent(deviceId)}/credential`,
    );
  }
}
