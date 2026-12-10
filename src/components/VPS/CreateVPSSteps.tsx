/**
 * CreateVPSSteps Component
 * Dynamic step renderer for VPS creation modal that adapts based on provider type
 */

import React from "react";
import type { CreateVPSForm } from "@/types/vps";
import type { ProviderType } from "@/types/provider";

// Linode components
import LazyOSSelection from "@/components/VPS/LazyOSSelection";
import LazyDeploymentSelection from "@/components/VPS/LazyDeploymentSelection";
import LazyStackScriptConfig from "@/components/VPS/LazyStackScriptConfig";
import LinodeConfiguration from "@/components/VPS/LinodeConfiguration";
import type { CheckoutAdjustmentsValue } from "@/components/billing/CheckoutAdjustments";

interface CreateVPSStepsProps {
  step: number;
  providerType: ProviderType;
  formData: CreateVPSForm;
  onFormChange: (updates: Partial<CreateVPSForm>) => void;

  // Linode-specific props
  linodeStackScripts?: any[];
  selectedStackScript?: any | null;
  onStackScriptSelect?: (script: any | null) => void;
  stackscriptData?: Record<string, any>;
  onStackScriptDataChange?: (data: Record<string, any>) => void;
  allowedImagesDisplay?: string;
  _osGroups?: Record<
    string,
    {
      name: string;
      key: string;
      versions: Array<{ id: string; label: string }>;
    }
  >;
  effectiveOsGroups?: Record<
    string,
    {
      name: string;
      key: string;
      versions: Array<{ id: string; label: string }>;
    }
  >;
  selectedOSGroup?: string | null;
  onOSGroupSelect?: (group: string | null) => void;
  selectedOSVersion?: Record<string, string>;
  onOSVersionSelect?: (key: string, version: string) => void;
  checkoutAdjustments?: CheckoutAdjustmentsValue;
  onCheckoutChange?: (next: CheckoutAdjustmentsValue) => void;
}

export const CreateVPSSteps: React.FC<CreateVPSStepsProps> = ({
  step,
  formData,
  onFormChange,
  linodeStackScripts = [],
  selectedStackScript = null,
  onStackScriptSelect = () => {},
  stackscriptData = {},
  onStackScriptDataChange = () => {},
  allowedImagesDisplay = "",
  effectiveOsGroups = {},
  selectedOSGroup = null,
  onOSGroupSelect = () => {},
  selectedOSVersion = {},
  onOSVersionSelect = () => {},
  checkoutAdjustments,
  onCheckoutChange,
}) => {
  // Step 2: Deployment selection
  if (step === 2) {
    return (
      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-muted-foreground mb-2">
            StackScript Deployments (Optional)
          </label>
          <LazyDeploymentSelection
            stackScripts={linodeStackScripts}
            selectedStackScript={selectedStackScript}
            onStackScriptSelect={onStackScriptSelect}
          />
        </div>
      </div>
    );
  }

  // Step 3: Deployment configuration (conditional)
  if (step === 3) {
    return (
      <LazyStackScriptConfig
        selectedStackScript={selectedStackScript}
        stackscriptData={stackscriptData}
        onStackScriptDataChange={onStackScriptDataChange}
        allowedImagesDisplay={allowedImagesDisplay}
      />
    );
  }

  // Step 4: OS selection
  if (step === 4) {
    return (
      <div className="space-y-4">
        <LazyOSSelection
          osGroups={effectiveOsGroups}
          selectedOSGroup={selectedOSGroup}
          selectedOSVersion={selectedOSVersion}
          onOSGroupSelect={onOSGroupSelect}
          onOSVersionSelect={onOSVersionSelect}
          onImageSelect={(imageId) => onFormChange({ image: imageId })}
        />
      </div>
    );
  }

  // Step 5: Configuration/Finalization
  if (step === 5) {
    return (
      <div className="space-y-4">
        <LinodeConfiguration
          formData={formData}
          onChange={onFormChange}
          checkoutAdjustments={checkoutAdjustments}
          onCheckoutChange={onCheckoutChange}
        />
      </div>
    );
  }

  return null;
};
