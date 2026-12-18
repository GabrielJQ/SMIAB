import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';

/**
 * @description Punto de entrada principal (Entry Point) de la aplicación NestJS.
 * Se encarga de instanciar el servidor HTTP, aplicar políticas de seguridad (Helmet, CORS),
 * configurar los 'Pipes' globales para validación de DTOs y levantar la documentación interactiva con Swagger.
 * @returns {Promise<void>}
 */
async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // ==========================================
  // SEGURIDAD HTTP (Cabeceras recomendadas)
  // ==========================================
  app.use(helmet());

  // ==========================================
  // CONFIGURACIÓN CORS (SMIAB <-> SAI)
  // ==========================================
  app.enableCors({
    origin: [
      'http://127.0.0.1:3001',
      'http://localhost:3001',
      'http://127.0.0.1:8000',
      'http://localhost:8000',
      'http://10.101.21.24', // IP Real del Servidor Unificado (Frontend y SAI)
    ],
    // VITAL: Agregamos OPTIONS para las peticiones preflight del navegador
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
    // VITAL: Permitimos explícitamente el token JWT y el selector opcional de unidad operativa
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'X-Unit-Id'],
  });

  // ==========================================
  // PIPES DE VALIDACIÓN GLOBAL
  // ==========================================
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );

  // ==========================================
  // CONFIGURACIÓN DE SWAGGER (DOCUMENTACIÓN)
  // ==========================================
  const config = new DocumentBuilder()
    .setTitle('Bienestar Printers API')
    .setDescription('API para gestión de impresoras y estadísticas')
    .setVersion('1.0')
    .addTag('Printers')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api', app, document);

  // ==========================================
  // PUERTO E IPV4 (Evita el conflicto ERR_CONNECTION_REFUSED)
  // ==========================================
  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}
bootstrap();
