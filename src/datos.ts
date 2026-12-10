/** Consultas compartidas entre pantallas. Una sola clave por dato para que se actualicen juntas. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { Config, ModoDescuento } from '../shared/tipos';
import { api } from './api';

export function useConfig() {
  return useQuery({ queryKey: ['config'], queryFn: () => api.get<Config>('/config'), staleTime: 5 * 60_000 });
}

export interface Moneda {
  codigo: string;
  nombre: string;
  simbolo: string;
  decimales: number;
  es_base: number;
  activa: number;
  cotizacion: number | null;
  cotizacion_fecha: string | null;
  cotizacion_al_dia: boolean;
}

export function useMonedas() {
  return useQuery({ queryKey: ['monedas'], queryFn: () => api.get<Moneda[]>('/monedas') });
}

export interface TipoHabitacion {
  id: number;
  nombre: string;
  capacidad_min: number;
  capacidad_max: number;
  descripcion: string | null;
  orden: number;
  activo: number;
}

export function useTiposHabitacion() {
  return useQuery({ queryKey: ['tipos-habitacion'], queryFn: () => api.get<TipoHabitacion[]>('/tipos-habitacion'), staleTime: 60_000 });
}

export interface Producto {
  id: number;
  nombre: string;
  categoria: string;
  precio: number;
  iva: number;
  articulo_id: number | null;
  orden: number;
  activo: number;
}

export function useProductos() {
  return useQuery({ queryKey: ['productos'], queryFn: () => api.get<Producto[]>('/productos'), staleTime: 60_000 });
}

export interface TipoCliente {
  id: number;
  nombre: string;
  /** 'porcentaje' usa `descuento_pct`; 'monto' usa `descuento_monto` (guaraníes por noche). */
  descuento_modo: ModoDescuento;
  descuento_pct: number;
  descuento_monto: number;
  activo: number;
}

export function useTiposCliente() {
  return useQuery({ queryKey: ['tipos-cliente'], queryFn: () => api.get<TipoCliente[]>('/tipos-cliente'), staleTime: 60_000 });
}

/**
 * Después de una operación que mueve el estado del hotel, refresca todo lo que pudo cambiar.
 * Es más simple y seguro que llevar la cuenta de qué pantalla depende de qué.
 */
export function useRefrescar() {
  const consultas = useQueryClient();
  return useCallback(() => consultas.invalidateQueries(), [consultas]);
}
