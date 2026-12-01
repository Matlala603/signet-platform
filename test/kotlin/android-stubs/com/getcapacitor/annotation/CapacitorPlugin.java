package com.getcapacitor.annotation;
public @interface CapacitorPlugin {
 String name(); Permission[] permissions() default {};
}
