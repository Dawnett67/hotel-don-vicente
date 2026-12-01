/** Error con respuesta HTTP y mensaje listo para mostrar al usuario. */
export class ErrorApp extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 500,
    public codigo: string,
    mensaje: string,
    public datos?: unknown,
  ) {
    super(mensaje);
  }
}

export const invalido = (mensaje: string, datos?: unknown) => new ErrorApp(400, 'invalido', mensaje, datos);
export const noAutenticado = (mensaje = 'Inicie sesión para continuar') =>
  new ErrorApp(401, 'no_autenticado', mensaje);
export const prohibido = (mensaje = 'Esta acción requiere permisos de administrador') =>
  new ErrorApp(403, 'prohibido', mensaje);
export const noEncontrado = (que: string) => new ErrorApp(404, 'no_encontrado', `${que} no existe`);
export const conflicto = (mensaje: string, datos?: unknown) => new ErrorApp(409, 'conflicto', mensaje, datos);
