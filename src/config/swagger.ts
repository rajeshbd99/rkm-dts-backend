import swaggerJsdoc from 'swagger-jsdoc';

export const swaggerSpec = swaggerJsdoc({
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'RKM Donation Tracking System (RKM DTS) API',
      version: '1.0.0',
      description: 'Authenticated REST API for Ramakrishna Mission Donation Tracking System',
    },
    servers: [
      {
        url: '/api/v1',
        description: 'Version 1 API',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
  },
  apis: ['./src/routes/*.ts'],
});
