export interface BrandConfig {
  appName: string;
  tagline: string;
  supportEmail: string;
  supportPhone: string;
  colors: {
    tealDeep: string;
    greenPrimary: string;
    greenLight: string;
    coralAction: string;
    canvasBg: string;
    surfaceBg: string;
    textPrimary: string;
    textSecondary: string;
    border: string;
    warning: string;
    error: string;
  };
}

export const BRAND_CONFIG: BrandConfig = {
  appName: 'GestorClin',
  tagline: 'Gestão integrada para clínicas multiprofissionais',
  supportEmail: 'suporte@conectaclin.com.br',
  supportPhone: '(11) 3090-4200',
  colors: {
    tealDeep: '#134E52',
    greenPrimary: '#388D72',
    greenLight: '#E8F3EE',
    coralAction: '#E47056',
    canvasBg: '#F6F8F7',
    surfaceBg: '#FFFFFF',
    textPrimary: '#26332E',
    textSecondary: '#68756F',
    border: '#E3EAE6',
    warning: '#C58A32',
    error: '#C45151',
  },
};
